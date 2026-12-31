import { useQuery } from "@tanstack/react-query";
import {
  defaultModelCapabilities,
  smartModelIdentity,
  type ModelIdentity,
  type ModelProfile,
  type ModelProfilesResponse,
} from "@ccrelay/model-meta";
import { api } from "@/api/client";

export const modelProfilesKey = ["clientConfig", "modelProfiles"] as const;

export function useModelProfiles(enabled = true) {
  return useQuery({
    queryKey: modelProfilesKey,
    staleTime: 0,
    queryFn: api.getModelProfiles,
    refetchInterval: 60_000,
    enabled,
  });
}

export function profileForSlug(data: ModelProfilesResponse, slug: string): ModelProfile {
  const identity =
    data.routes.find(m => m.slug === slug) ??
    (data.providerId ? { providerId: data.providerId, modelId: slug } : smartModelIdentity(slug));
  return findProfile(data, identity);
}

export function findProfile(
  data: ModelProfilesResponse,
  { providerId, modelId }: ModelIdentity
): ModelProfile {
  return (
    data.profiles.find(m => m.providerId === providerId && m.modelId === modelId) ?? {
      providerId,
      modelId,
      global: defaultModelCapabilities(modelId),
      codex: {},
    }
  );
}
