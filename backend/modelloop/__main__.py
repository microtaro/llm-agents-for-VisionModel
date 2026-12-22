"""Fixed-port, single-process startup (no reload: a reload would cut the workers' answers going).
Written as annotation's agent_app/__main__.py."""

import faulthandler
import logging
import os
import sys

import uvicorn

from .app import create_app
from .config import server_port


def main():
    if len(sys.argv) > 1:  # the commands (cli.py); no arguments serves
        from .cli import main as cli

        raise SystemExit(cli(sys.argv[1:]))
    faulthandler.enable()
    logging.basicConfig(level=logging.INFO)
    try:
        port = server_port()
        if int(os.environ.get("PORT", port)) != port:
            raise ValueError("PORT must match the configured fixed backend port")
    except (OSError, KeyError, ValueError) as exc:
        logging.getLogger("modelloop").error("Cannot start modelloop: %s", exc)
        raise SystemExit(1) from exc
    app = create_app()
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="127.0.0.1",
            port=port,
            workers=1,
            reload=False,
            access_log=os.environ.get("DEBUG") == "1",
            # Quitting waits for the connections to close this long at most.
            timeout_graceful_shutdown=3,
        )
    )
    # The screen's quit ends it as Ctrl+C does: the workers' CLIs end with it.
    app.state.quit = lambda: setattr(server, "should_exit", True)
    server.run()


if __name__ == "__main__":
    main()
