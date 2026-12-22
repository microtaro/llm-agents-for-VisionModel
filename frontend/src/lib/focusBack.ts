let pending: string | null = null;

/** Remember the image whose card takes the focus on the next gallery. */
export function focusImageNext(imageId: string) {
  pending = imageId;
}

/** The image to focus now, once. */
export function takeFocusImage(): string | null {
  const id = pending;
  pending = null;
  return id;
}
