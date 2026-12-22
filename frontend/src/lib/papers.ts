import { ApiError } from "@/api/client";
import type { Paper, Shown } from "@/api/types";
import { go } from "./route";

export function passage({ paper_id, part }: Pick<Paper, "paper_id" | "part">) {
  return { paper_id, part };
}

export function openPapers(experimentId: string, where: Shown["where"] = {}) {
  go({ screen: "objects", experimentId, type: "paper", id: null, where, title: "" });
}

export async function documentBody(data: FormData) {
  const file = data.get("file");
  const field = (name: string) => {
    const value = data.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const text = field("body");
  const meta = {
    title: field("title"),
    source: field("source"),
    keywords: data.get("keywords"),
    kind: data.get("kind"),
  };
  if (!meta.title || !meta.source) throw new ApiError(422, "paper_meta", "");
  if (!(file instanceof File && file.name)) {
    if (!text) throw new ApiError(422, "paper_required", "");
    return { ...meta, text };
  }
  if (text) throw new ApiError(422, "paper_required", "");
  if (file.size > 24 * 1024 * 1024) throw new ApiError(422, "paper_size", "");
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === "string"
          ? resolve(reader.result.split(",")[1])
          : reject(new ApiError(422, "paper_pdf", ""));
      reader.onerror = () => reject(new ApiError(422, "paper_pdf", ""));
      reader.readAsDataURL(file);
    });
    return { ...meta, pdf };
  }
  if (!/\.(txt|md)$/i.test(file.name)) throw new ApiError(422, "paper_required", "");
  return { ...meta, text: await file.text() };
}
