/** Google Cloud API-key (Express) endpoint. Not the project-scoped OAuth OpenAI gateway. */
export const GOOGLE_AI_PLATFORM_BASE = "https://aiplatform.googleapis.com/v1/publishers/google";

export function googleGenerationModel(path: string): string | undefined {
  return /^\/models\/(gemini-[\w.-]+):(?:streamGenerateContent|generateContent)$/.exec(path)?.[1];
}

export function isGoogleAIPlatform(baseUrl?: string): boolean {
  return baseUrl?.trim().replace(/\/+$/, "") === GOOGLE_AI_PLATFORM_BASE;
}
