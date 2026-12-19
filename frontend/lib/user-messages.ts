import type { FormEvent } from "react";

const technicalErrorPattern =
  /(?:failed to fetch|fetch failed|networkerror|load failed|unexpected (?:token|end)|not valid json|internal server error|bad gateway|service unavailable|econn(?:reset|refused)|enotfound|etimedout|err_network|aborterror|operation was aborted|timed? ?out|sqlstate|er_[a-z_]+|traceback|stack trace|worksheet named .+ not found|no sheet named|file is not a zip file|excel file format cannot be determined|invalid literal for|cannot read propert|is not a function|keyerror|errno|invalid url|no database connection|cannot connect|could not connect|unknown column|does not exist|doesn't exist|\berror\s*:|(?:type|syntax|reference|range|uri|network|abort)error\s*:|[a-z]:\\|\/(?:home|app|var|usr|tmp)\/)/i;

export class UserVisibleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserVisibleError";
  }
}

export function userVisibleError(
  message: unknown,
  fallback: string,
): UserVisibleError {
  if (typeof message !== "string" || !message.trim()) {
    return new UserVisibleError(fallback);
  }

  const cleanedMessage = message.trim();
  return new UserVisibleError(
    technicalErrorPattern.test(cleanedMessage) ? fallback : cleanedMessage,
  );
}

export function userVisibleErrorFromPayload(
  payload: unknown,
  fallback: string,
): UserVisibleError {
  const message =
    typeof payload === "object" && payload !== null && "error" in payload
      ? payload.error
      : undefined;
  return userVisibleError(message, fallback);
}

export function userVisibleErrorMessage(
  caught: unknown,
  fallback: string,
): string {
  return caught instanceof UserVisibleError && caught.message.trim()
    ? caught.message
    : fallback;
}

export function setFriendlyValidationMessage(
  event: FormEvent<HTMLFormElement>,
): void {
  const field = event.target;
  if (
    !(field instanceof HTMLInputElement) &&
    !(field instanceof HTMLTextAreaElement) &&
    !(field instanceof HTMLSelectElement)
  ) {
    return;
  }

  const { validity } = field;
  const supportsLengthConstraints =
    field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
  if (validity.valueMissing) {
    field.setCustomValidity("Lengkapi kolom ini sebelum melanjutkan.");
  } else if (validity.tooShort && supportsLengthConstraints) {
    field.setCustomValidity(`Masukkan minimal ${field.minLength} karakter.`);
  } else if (validity.tooLong && supportsLengthConstraints) {
    field.setCustomValidity(`Maksimal ${field.maxLength} karakter.`);
  } else if (validity.patternMismatch) {
    field.setCustomValidity(field.title || "Format isian belum sesuai. Periksa kembali.");
  } else if (validity.typeMismatch) {
    field.setCustomValidity("Format isian belum sesuai. Periksa kembali.");
  } else if (validity.rangeUnderflow || validity.rangeOverflow) {
    field.setCustomValidity("Nilai isian berada di luar batas yang diperbolehkan.");
  } else if (validity.stepMismatch) {
    field.setCustomValidity("Gunakan angka sesuai ketentuan pada kolom ini.");
  }
}

export function clearFriendlyValidationMessage(
  event: FormEvent<HTMLFormElement>,
): void {
  const field = event.target;
  if (
    field instanceof HTMLInputElement ||
    field instanceof HTMLTextAreaElement ||
    field instanceof HTMLSelectElement
  ) {
    field.setCustomValidity("");
  }
}
