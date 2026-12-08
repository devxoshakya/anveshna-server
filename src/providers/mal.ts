import * as cheerio from "cheerio";
import { makeClient } from "./http";
import { cacheGet, cacheSet } from "./cache";

const BASE = "https://myanimelist.net";
const http = makeClient(BASE, `${BASE}/`, "mal");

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

export type MalEpisode = {
  number: number;
  title: string;
  aired: string | null;
  filler: boolean;
  recap: boolean;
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
 * The gap was 700ms; 400ms still serializes requests while saving a third of a
 * second per queued call. Raise MAL_SCRAPE_DELAY_MS if MAL starts refusing.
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
  Number(process.env.MAL_SCRAPE_DELAY_MS ?? 400),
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

const EPISODES_PER_PAGE = 100;
const MAX_EPISODE_PAGES = 12;

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * MAL renders air dates as "Nov 26, 2026". The API contract is ISO
 * (YYYY-MM-DD), matching what TMDB returns, so clients never have to parse two
 * formats. Unparseable values ("Not yet aired") become null.
 */
export function parseMalAirDate(
  text: string | null | undefined,
): string | null {
  const value = text?.trim();
  if (!value) return null;

  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return value;

  const match = value.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})$/);
  if (!match) return null;

  const month = MONTHS[match[1].toLowerCase()];
  const day = Number.parseInt(match[2], 10);
  if (!month || day < 1 || day > 31) return null;

  return `${match[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseEpisodeRows(
  $: cheerio.CheerioAPI,
  malId: number,
): MalEpisode[] {
  const episodes: MalEpisode[] = [];
  const seen = new Set<number>();

  $("tr").each((_, element) => {
    const row = $(element);
    const numberCell = row.find("td.episode-number");
    if (!numberCell.length) return;

    const titleCell = row.find("td.episode-title");
    // MAL renders a "Compact" summary row alongside the detailed rows. It
    // stacks every episode number/title inside one row, so a valid detailed
    // row has exactly one title anchor.
    if (titleCell.find("a").length !== 1) return;

    const rawNumber = numberCell.text().trim();
    if (!/^\d{1,4}$/.test(rawNumber)) return;

    const number = Number.parseInt(rawNumber, 10);
    if (!Number.isInteger(number) || seen.has(number)) return;

    const link = titleCell.find("a").first();
    const title = link.text().trim();
    if (!title) return;

    const aired = parseMalAirDate(row.find("td.episode-aired").text());

    const cellText = titleCell.text().toLowerCase();
    seen.add(number);
    episodes.push({
      number,
      title,
      aired,
      filler: cellText.includes("filler"),
      recap: cellText.includes("recap"),
    });
  });

  return episodes;
}

async function scrapeEpisodes(malId: number): Promise<MalEpisode[]> {
  const episodes: MalEpisode[] = [];

  for (let page = 0; page < MAX_EPISODE_PAGES; page += 1) {
    const offset = page * EPISODES_PER_PAGE;
    const response = await http.get(`/anime/${malId}/_/episode`, {
      params: offset ? { offset } : {},
    });
    const rows = parseEpisodeRows(cheerio.load(response.data), malId);
    episodes.push(...rows);
    if (rows.length < EPISODES_PER_PAGE) break;
  }

  return episodes;
}

export async function getMalMetadata(
  malId: number,
): Promise<MalMetadata | null> {
  const cacheKey = `mal:meta:${malId}`;
  const cached = await cacheGet<MalMetadata>(cacheKey);
  if (cached) return cached;

  const result = await malQueue.add(() => scrapeMetadata(malId));
  if (result) await cacheSet(cacheKey, result, "mapping");
  return result;
}

export async function getMalPictures(malId: number): Promise<MalPicture[]> {
  const cacheKey = `mal:pictures:${malId}`;
  const cached = await cacheGet<MalPicture[]>(cacheKey);
  if (cached) return cached;

  const result = await malQueue.add(() => scrapePictures(malId));
  await cacheSet(cacheKey, result, "mapping");
  return result;
}

export async function getMalEpisodes(malId: number): Promise<MalEpisode[]> {
  if (!Number.isInteger(malId) || malId <= 0) return [];

  const cacheKey = `mal:episodes:${malId}`;
  const cached = await cacheGet<MalEpisode[]>(cacheKey);
  if (cached) return cached;

  const result = await malQueue.add(() => scrapeEpisodes(malId));
  await cacheSet(cacheKey, result, "mapping");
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
