import * as cheerio from "cheerio";
import { makeClient } from "./http";
import { cacheGet, cacheSet } from "./cache";

const BASE = "https://myanimelist.net";
const http = makeClient(BASE, `${BASE}/`);

export type MalMetadata = {
  malId: number;
  title: string;
  titleEnglish: string | null;
  titleJapanese: string | null;
  score: number | null;
  scoredBy: number | null;
  rank: number | null;
  episodes: number | null;
};

export type MalPicture = {
  image: string;
  thumbnail: string | null;
};

export type MalEnrichment = {
  malId: number;
  score: number | null;
  scoredBy: number | null;
  pictures: MalPicture[];
};

/**
 * MAL is strict about scraping. Keep one request in flight with a small gap;
 * the API is a single long-running process, so an in-memory queue is enough.
 */
class RateLimitQueue {
  private queue: Array<() => Promise<void>> = [];
  private running = false;

  constructor(private readonly delayMs: number) {}

  add<T>(task: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push(async () => {
        try {
          resolve(await task());
        } catch (error) {
          reject(error);
        }
      });
      void this.process();
    });
  }

  private async process() {
    if (this.running) return;
    this.running = true;

    while (this.queue.length) {
      const task = this.queue.shift();
      if (!task) break;
      await task();
      if (this.queue.length) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      }
    }

    this.running = false;
  }
}

const malQueue = new RateLimitQueue(
  Number(process.env.MAL_SCRAPE_DELAY_MS ?? 700),
);

function fullSizeImage(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/\/r\/\d+x\d+\//, "/");
}

function sidebarText($: cheerio.CheerioAPI, label: string): string | null {
  let value: string | null = null;

  $(".leftside .spaceit_pad, .leftside .spaceit").each((_, element) => {
    const row = $(element);
    const dark = row.find("span.dark_text").first();
    if (
      !dark.length ||
      dark.text().trim().replace(/:$/, "").toLowerCase() !==
        label.toLowerCase()
    ) {
      return;
    }

    const clone = row.clone();
    clone.find("span.dark_text").remove();
    const text = clone.text().trim().replace(/^,\s*/, "");
    value =
      text && text.toLowerCase() !== "unknown" && text !== "add some"
        ? text
        : null;
  });

  return value;
}

async function scrapeMetadata(malId: number): Promise<MalMetadata | null> {
  const response = await http.get(`/anime/${malId}`);
  const $ = cheerio.load(response.data);

  const title =
    $("h1.title-name strong").first().text().trim() ||
    $('span[itemprop="name"]').first().text().trim();
  if (!title) return null;

  const scoreText = $('span[itemprop="ratingValue"]').first().text().trim();
  const score =
    scoreText && !Number.isNaN(Number.parseFloat(scoreText))
      ? Number.parseFloat(scoreText)
      : null;

  const scoredByText = $('span[itemprop="ratingCount"]').first().text().trim();
  const scoredBy = scoredByText
    ? Number.parseInt(scoredByText.replace(/,/g, ""), 10) || null
    : null;

  const rankText = sidebarText($, "Rank");
  const rank = rankText
    ? Number.parseInt(rankText.replace(/[#,]/g, ""), 10) || null
    : null;

  const episodesText = sidebarText($, "Episodes");
  const episodes = episodesText
    ? Number.parseInt(episodesText, 10) || null
    : null;

  return {
    malId,
    title,
    titleEnglish: sidebarText($, "English"),
    titleJapanese: sidebarText($, "Japanese"),
    score,
    scoredBy,
    rank,
    episodes,
  };
}

function parsePictures($: cheerio.CheerioAPI): MalPicture[] {
  const seen = new Set<string>();
  const pictures: MalPicture[] = [];

  $('a[href*="cdn.myanimelist.net"]').each((_, element) => {
    const href = $(element).attr("href");
    if (!href || !/\.(jpe?g|png|webp)(\?|$)/i.test(href)) return;
    if (seen.has(href)) return;
    seen.add(href);

    const thumbnail = fullSizeImage(
      $(element).find("img").first().attr("data-src") ||
        $(element).find("img").first().attr("src") ||
        null,
    );

    pictures.push({ image: href, thumbnail });
  });

  return pictures;
}

async function scrapePictures(malId: number): Promise<MalPicture[]> {
  const response = await http.get(`/anime/${malId}/_/pics`);
  return parsePictures(cheerio.load(response.data));
}

export async function getMalMetadata(
  malId: number,
): Promise<MalMetadata | null> {
  const cacheKey = `mal:meta:${malId}`;
  const cached = cacheGet<MalMetadata>(cacheKey);
  if (cached) return cached;

  const result = await malQueue.add(() => scrapeMetadata(malId));
  if (result) cacheSet(cacheKey, result, "mapping");
  return result;
}

export async function getMalPictures(malId: number): Promise<MalPicture[]> {
  const cacheKey = `mal:pictures:${malId}`;
  const cached = cacheGet<MalPicture[]>(cacheKey);
  if (cached) return cached;

  const result = await malQueue.add(() => scrapePictures(malId));
  cacheSet(cacheKey, result, "mapping");
  return result;
}

export async function getMalEnrichment(
  malId: number | null,
): Promise<MalEnrichment | null> {
  if (!malId || !Number.isInteger(malId) || malId <= 0) return null;

  const [metadata, pictures] = await Promise.all([
    getMalMetadata(malId).catch(() => null),
    getMalPictures(malId).catch(() => []),
  ]);

  if (!metadata && pictures.length === 0) return null;

  return {
    malId,
    score: metadata?.score ?? null,
    scoredBy: metadata?.scoredBy ?? null,
    pictures,
  };
}
