"""A small index into the source diff (definition 26). No imports or execution of a trial.

Only a literal and a unique counterpart can be compared. An omitted argument is different
from a library default. All other edits remain accessible in the original diff.
"""

import ast
import math
from collections import Counter, defaultdict

from .plans import RECORDED


def _literal(node):
    if isinstance(node, ast.Constant):
        v = node.value
        if type(v) in (int, float) and -(2**53) < v < 2**53 and math.isfinite(v):
            return v
        if type(v) is bool or (isinstance(v, str) and 0 < len(v) <= 160):
            return v
    if (
        isinstance(node, ast.UnaryOp)
        and isinstance(node.op, ast.USub)
        and isinstance(node.operand, ast.Constant)
    ):
        v = _literal(node.operand)
        if type(v) in (int, float):
            return -v
    return None


def _path(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        parent = _path(node.value)
        return f"{parent}.{node.attr}" if parent else None
    return None


def _dimension(node):
    """Small integer products in declarations such as 3 * 32 * 32. No eval."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mult):
        left, right = _dimension(node.left), _dimension(node.right)
        if type(left) is int and type(right) is int and 0 < left * right < 2**53:
            return left * right
        return None
    return _literal(node)


def _declared_arg(node, parameters):
    if isinstance(node, ast.Name):
        return node.id in parameters
    if isinstance(node, ast.Tuple):
        return 0 < len(node.elts) <= 4 and all(
            type(_dimension(x)) is int for x in node.elts
        )
    return _dimension(node) is not None


def _layer(node, parameters=()):
    if (
        isinstance(node, ast.Call)
        and (name := _path(node.func))
        and name.startswith(("nn.", "torch.nn."))
    ):
        if not name.split(".")[-1][0].isupper():
            return None
        if name in ("nn.Sequential", "torch.nn.Sequential"):
            if (
                not node.keywords
                and 0 < len(node.args) <= 16
                and all(_layer(child, parameters) for child in node.args)
            ):
                text = ast.unparse(node)
                return text if len(text) <= 640 else None
            return None
        args = [*node.args, *(k.value for k in node.keywords)]
        if all(_declared_arg(a, parameters) for a in args) and all(
            k.arg for k in node.keywords
        ):
            text = ast.unparse(node)
            return text if len(text) <= 160 else None
    return None


class _Declarations(ast.NodeVisitor):
    def __init__(self, code):
        self.scope = ()
        self.parameters = ()
        self.calls = Counter()
        self.values = {}
        self.layers = set()
        self.assigned = {}
        self.declarations = {}
        self.sites = defaultdict(list)
        self.grad = defaultdict(dict)
        self.visit(ast.parse(code))

    def _set(self, kind, target, field, node, value):
        key = (self.scope, kind, target, field)
        self.values[key] = (value if key not in self.values else None, node.lineno)

    def _block(self, node):
        self.scope += (node.name,)
        previous = self.parameters
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            args = node.args
            self.parameters = {
                a.arg
                for a in [*args.posonlyargs, *args.args, *args.kwonlyargs]
                if a.arg != "self"
            }
        self.generic_visit(node)
        self.parameters = previous
        self.scope = self.scope[:-1]

    visit_ClassDef = visit_FunctionDef = visit_AsyncFunctionDef = _block

    def visit_Assign(self, node):
        for item in node.targets:
            name = _path(item)
            if not self.scope and name and name.isidentifier() and name.isupper():
                self._set("constant", "", name, node, _literal(node.value))
            elif name and name.startswith("self.") and self.scope[-1:] == ("__init__",):
                field = name.removeprefix("self.")
                self.assigned[field] = (
                    node.value if field not in self.assigned else None
                )
                layer = _layer(node.value, self.parameters)
                if layer:
                    self.layers.update(ast.walk(node.value))
                    self.declarations[self.scope, field] = node.value
                self._set("layer", "", name.removeprefix("self."), node, layer)
        self.generic_visit(node)

    def visit_Call(self, node):
        target = _path(node.func)
        if target and target.startswith("self.") and self.scope:
            name = target.removeprefix("self.")
            if self.scope[-1] == "__init__" and name.endswith(".requires_grad_"):
                field = name.removesuffix(".requires_grad_")
                values = self.grad[self.scope]
                values[field] = (
                    _literal(node.args[0])
                    if len(node.args) == 1 and not node.keywords and field not in values
                    else None
                )
            else:
                self.sites[self.scope[:-1], name].append((self.scope[-1], node))
        if target and node not in self.layers:
            self.calls[self.scope, target] += 1
            for k in node.keywords:
                if k.arg and target == "record.Record" and k.arg in RECORDED:
                    self._set("model", "", k.arg, k, _literal(k.value))
                elif k.arg and not target.startswith("record."):
                    self._set("keyword", target, k.arg, k, _literal(k.value))
        self.generic_visit(node)

    def visit_Dict(self, node):
        # Optimizer parameter groups can move. Match by the group's explicit name.
        fields = {_literal(k): v for k, v in zip(node.keys, node.values, strict=True)}
        name = _literal(fields.get("name"))
        if (
            isinstance(name, str)
            and "params" in fields
            and len(fields) == len(node.keys)
        ):
            for k, v in fields.items():
                if (
                    isinstance(k, str)
                    and k.isidentifier()
                    and k not in ("params", "name")
                ):
                    self._set("group", name, k, v, _literal(v))
        self.generic_visit(node)


def _read(code):
    try:
        return _Declarations(code)
    except (SyntaxError, ValueError, RecursionError, OverflowError):
        return None


def program_key(code):
    """Rewording the hypothesis or adding a comment doesn't change the program."""
    try:
        return ast.dump(ast.parse(code))
    except (SyntaxError, ValueError, RecursionError, OverflowError):
        return code


def _block_info(node):
    """Keep formal parameter names symbolic. Never infer runtime tensor shapes."""
    kind = _path(node.func).split(".")[-1]
    out = {"kind": kind, "code": ast.unparse(node), "line": node.lineno}
    if kind == "Linear":
        names = ["in_features", "out_features", "bias", "device", "dtype"]
    elif kind == "LayerNorm":
        names = [
            "normalized_shape",
            "eps",
            "elementwise_affine",
            "bias",
            "device",
            "dtype",
        ]
    elif kind == "Conv2d":
        names = [
            "in_channels",
            "out_channels",
            "kernel_size",
            "stride",
            "padding",
            "dilation",
            "groups",
            "bias",
            "padding_mode",
            "device",
            "dtype",
        ]
    else:
        return out
    if len(node.args) > len(names):
        return out
    args = dict(zip(names, node.args, strict=False))
    for k in node.keywords:
        if k.arg in args or k.arg not in names:
            return out
        args[k.arg] = k.value
    if kind == "LayerNorm":
        shape = args.get("normalized_shape")
        if not shape:
            return out
        sizes = [
            _dimension(v)
            for v in (shape.elts if isinstance(shape, ast.Tuple) else [shape])
        ]
        if not sizes or any(type(n) is not int or n <= 0 for n in sizes):
            return out
        out["normalized_shape"] = sizes
        affine = (
            _literal(args["elementwise_affine"])
            if "elementwise_affine" in args
            else True
        )
        bias = _literal(args["bias"]) if "bias" in args else True
        if affine is False:
            out["params"] = 0
        elif affine is True and type(bias) is bool:
            params = math.prod(sizes) * (1 + int(bias))
            if params < 2**53:
                out["params"] = params
        return out
    if kind == "Linear" and all(k in args for k in names[:2]):
        sizes = [args[k] for k in names[:2]]
        if any(isinstance(a, ast.Name) for a in sizes) and all(
            isinstance(a, ast.Name) or type(_dimension(a)) is int for a in sizes
        ):
            out["dimensions"] = [
                a.id if isinstance(a, ast.Name) else _dimension(a) for a in sizes
            ]
    args = {k: _dimension(v) for k, v in args.items()}
    inputs, outputs = args.get(names[0]), args.get(names[1])
    groups = args.get("groups", 1)
    kernel = args.get("kernel_size") if kind == "Conv2d" else 1
    bias = args.get("bias", True)
    if not isinstance(bias, bool) or any(
        type(n) is not int or n <= 0 for n in (inputs, outputs, groups, kernel)
    ):
        return out
    params = (inputs // groups * kernel**2 + int(bias)) * outputs
    if inputs % groups or outputs % groups or params >= 2**53:
        return out
    if kind == "Conv2d":
        out["kernel"] = kernel
    return {**out, "inputs": inputs, "outputs": outputs, "params": params}


def _sequence(source, scope, field):
    node = source.declarations.get((scope, field))
    return _flatten(node) if node else []


def _flatten(node):
    if _path(node.func) in ("nn.Sequential", "torch.nn.Sequential"):
        return [block for child in node.args for block in _flatten(child)]
    return [_block_info(node)]


def _insertion(before, after):
    """Only a unique extra declaration. Repeated identical blocks may be ambiguous."""
    if not before or len(after) != len(before) + 1:
        return None
    old = [block["code"] for block in before]
    new = [block["code"] for block in after]
    positions = [i for i in range(len(new)) if old == new[:i] + new[i + 1 :]]
    return positions[0] if len(positions) == 1 else None


def _network(a, b, scope, field):
    before, after = _sequence(a, scope, field), _sequence(b, scope, field)
    return {
        "before": before,
        "after": after,
        "inserted": _insertion(before, after),
        "frozen": [name for name, flag in b.grad[scope].items() if flag is False],
        "sites": [
            {"method": method, "line": call.lineno, "code": ast.unparse(call)[:160]}
            for method, call in b.sites[scope[:-1], field][:4]
        ],
    }


def _linear(layer, node):
    """Draw the declaration only when a unique literal assignment fits this layer."""
    if (
        not isinstance(node, ast.Call)
        or _path(node.func) not in ("nn.Linear", "torch.nn.Linear")
        or not _layer(node)
    ):
        return None
    info = _block_info(node)
    if "params" not in info or info["params"] != layer["params"]:
        return None
    if not layer.get("out") or layer["out"][-1] != info["outputs"]:
        return None
    return {k: info[k] for k in ("line", "code", "inputs", "outputs")}


def recorded_layers(code, layers):
    """Enrich the recorded order without converting it to graph edges."""
    source = _read(code)
    result = []
    for pos, layer in enumerate(layers, 1):
        entry = {**layer, "position": pos}
        if source and layer["kind"] == "Linear":
            hint = _linear(layer, source.assigned.get(layer["path"]))
            if hint:
                entry["declaration"] = hint
        result.append(entry)
    return result


def layer_matches(before, after, old, new):
    """Match by path, accounting for index shifts in a fully recorded Sequential.

    Both declarations must be unique in their programs. A partial, nested or
    differently ordered trace is not sufficient evidence for a renumbering.
    """
    matches = {row["path"]: row for row in old}
    a, b = _read(before), _read(after)
    if not a or not b:
        return matches
    for scope, field in a.declarations.keys() & b.declarations.keys():
        if not all(
            source.assigned.get(field) is source.declarations[scope, field]
            for source in (a, b)
        ):
            continue
        left, right = _sequence(a, scope, field), _sequence(b, scope, field)
        at = _insertion(left, right)
        if at is None or at == len(left):
            continue

        def recorded(rows, blocks, prefix):
            group = [r for r in rows if r["path"].startswith(prefix)]
            if [(r["path"], r["kind"]) for r in group] != [
                (f"{prefix}{i}", block["kind"]) for i, block in enumerate(blocks)
            ]:
                return None
            return group

        previous = recorded(old, left, field + ".")
        current = recorded(new, right, field + ".")
        if previous and current:
            del matches[current[at]["path"]]
            for i, layer in enumerate(previous[at:], at):
                matches[current[i + 1]["path"]] = layer
    return matches


def edits(before, after):
    """Selected, unambiguous edits. None if either program cannot be read."""
    a, b = _read(before), _read(after)
    if a is None or b is None:
        return None
    return _edits(a, b)


def _edits(a, b):
    changed = []
    for key in sorted(a.values.keys() | b.values.keys()):
        scope, kind, target, field = key
        if kind == "keyword" and any(p.calls[scope, target] != 1 for p in (a, b)):
            continue
        old, prev_line = a.values.get(key, (None, None))
        new, line = b.values.get(key, (None, None))
        if (prev_line and old is None) or (line and new is None):
            continue
        if old == new and type(old) is type(new):
            continue
        changed.append(
            {
                "id": f"{kind}:{'.'.join(scope)}:{target}:{field}",
                "kind": kind,
                "scope": ".".join(scope),
                "target": target,
                "field": field,
                "before": old,
                "after": new,
                "before_line": prev_line,
                "line": line,
            }
        )
        if kind == "layer":
            changed[-1]["network"] = _network(a, b, scope, field)
    return changed


def change_kinds(before, after):
    """Positive evidence only. A readable edit can add to a declaration, never narrow it."""
    a, b = _read(before), _read(after)
    if a is None or b is None:
        return None
    found = {}
    if a.grad != b.grad:
        found["network"] = None
    for edit in _edits(a, b):
        kind, field, target = edit["kind"], edit["field"], edit["target"]
        if kind == "model":
            found[field] = edit["after"]
        elif kind == "layer":
            layers = edit["network"]["before"] + edit["network"]["after"]
            for layer in layers:
                found["loss" if layer["kind"].endswith("Loss") else "network"] = None
        elif kind == "group" or target.startswith("torch.optim."):
            found["optimizer"] = None
        elif kind == "keyword" and (
            target.endswith(("_loss", "Loss", "cross_entropy"))
            or field == "label_smoothing"
        ):
            found["loss"] = None
        elif kind == "keyword" and (
            field.endswith(("batch_size_per_image", "positive_fraction"))
            or target.endswith(("DataLoader", "Sampler"))
            and field in ("batch_size", "num_samples", "shuffle", "replacement")
        ):
            found["sampling"] = None
        elif (
            kind == "keyword"
            and field == "max_epochs"
            and target.split(".")[-1] == "Trainer"
        ):
            found["epochs"] = None
        elif kind == "constant" and field in ("EPOCHS", "INPUT_SIZE", "LR"):
            found["optimizer" if field == "LR" else field.lower()] = None
    return found


def highlights(before, after):
    """At most two changes in a trial's next steps. Never copy source into trial_path."""
    items = edits(before, after) or []
    changes = []
    order = ("layer", "model", "group", "keyword", "constant")
    for item in sorted(items, key=lambda x: order.index(x["kind"])):
        entry = {key: item[key] for key in ("kind", "target", "field")}
        if item["kind"] == "layer":
            for side in ("before", "after"):
                blocks = item["network"][side]
                if not blocks:
                    entry[side] = None
                    continue
                block = blocks[0]
                entry[side] = {
                    k: block[k] for k in ("kind", "inputs", "outputs") if k in block
                }
                if len(blocks) > 1:
                    entry[side] = {"kind": "Sequential", "layers": len(blocks)}
        elif item["kind"] == "model" or all(
            type(item[side]) in (int, float, type(None)) for side in ("before", "after")
        ):
            entry.update({side: item[side] for side in ("before", "after")})
        else:
            continue
        if entry["before"] != entry["after"]:
            changes.append(entry)
        if len(changes) == 2:
            break
    return changes


def initial(program):
    """Literal settings explicitly declared on the first proposal, which has no diff."""
    changes = edits("", program)
    if changes is None:
        return None
    order = ("model", "group", "layer", "constant")
    return sorted(
        [
            change
            for change in changes
            if change["kind"] in ("model", "layer", "group")
            or change["field"] in ("INPUT_SIZE", "EPOCHS", "BATCH_SIZE", "LR")
        ],
        key=lambda change: (order.index(change["kind"]), change["field"] != "backbone"),
    )
