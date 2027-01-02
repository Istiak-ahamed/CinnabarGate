import { Hono } from "hono";
import { z } from "zod";
import { clientKeyOf, mayUseProvider } from "../clientKeys.js";
import type { KeyManager } from "../keyManager.js";
import type { ProviderRegistry } from "../providers.js";

const SearchRequestSchema = z.object({
  query: z.string().trim().min(1),
  provider: z.string().optional(),
  maxResults: z.number().int().min(1).max(20).default(5),
});

export function createSearchRouter(
  registry: ProviderRegistry,
  keyManager: KeyManager,
  fetchImpl: typeof fetch = fetch,
): Hono {
  const router = new Hono();

  router.post("/", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = SearchRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "query string required", type: "validation_error" } }, 400);
    }

    const client = clientKeyOf(c);
    const searchProviders = registry.list().filter((p) => p.group === "search" && mayUseProvider(client, p.id));
    if (searchProviders.length === 0) {
      return c.json({ error: { message: "This virtual key may not use web search", type: "provider_not_allowed" } }, 403);
    }
    const chosen = parsed.data.provider
      ? searchProviders.find((p) => p.id === parsed.data.provider)
      : searchProviders.find((p) => keyManager.getDecryptedProviderKeys(p.id).length > 0);

    if (!chosen) {
      return c.json(
        {
          error: {
            message:
              "No search provider API key configured. Add a Tavily, Exa, Brave, Firecrawl, Linkup, Parallel, SerpSearch, or Keenable key in API Keys.",
            type: "missing_search_provider",
          },
        },
        401,
      );
    }

    const keys = keyManager.getDecryptedProviderKeys(chosen.id);
    if (keys.length === 0) {
      return c.json(
        { error: { message: `No API key configured for search provider "${chosen.id}".`, type: "missing_provider_key" } },
        401,
      );
    }

    const apiKey = keys[0].apiKey;
    const base = chosen.baseUrl.replace(/\/+$/, "");

    try {
      let upstream: Response;
      if (chosen.id === "brave-search") {
        const url = `${base}/web/search?q=${encodeURIComponent(parsed.data.query)}&count=${parsed.data.maxResults}`;
        upstream = await fetchImpl(url, {
          headers: { "X-Subscription-Token": apiKey, Accept: "application/json" },
        });
      } else if (chosen.id === "tavily") {
        upstream = await fetchImpl(`${base}/search`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            query: parsed.data.query,
            max_results: parsed.data.maxResults,
          }),
        });
      } else if (chosen.id === "exa-search") {
        upstream = await fetchImpl(`${base}/search`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": apiKey },
          body: JSON.stringify({ query: parsed.data.query, numResults: parsed.data.maxResults }),
        });
      } else {
        upstream = await fetchImpl(`${base}${chosen.chatPath}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ query: parsed.data.query, maxResults: parsed.data.maxResults }),
        });
      }

      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          "X-Cinnabar-Provider": chosen.id,
        },
      });
    } catch (err) {
      return c.json(
        { error: { message: err instanceof Error ? err.message : "Search request failed", type: "upstream_error" } },
        502,
      );
    }
  });

  return router;
}
