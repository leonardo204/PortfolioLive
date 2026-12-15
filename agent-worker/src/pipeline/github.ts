/**
 * GitHub 포트폴리오 저장소 읽기 (agent/src/pipeline/github_fetcher.py 와
 * routers/pipeline.py 의 _is_public_repo 를 옮긴 것)
 *
 * leonardo204/Portfolio 저장소의 projects/ 폴더 목록과 메인 README(한글, 영문)의 표에서
 * 프로젝트별 메타데이터를 읽습니다. 프로젝트 하나의 README 와 App Store 정보는
 * 워크플로 단계마다 따로 읽도록 fetchProject 로 나눠 두었습니다.
 */

import { log, pyRStrip, pyWsStrip, uniq } from "../util";
import { extractReadmeFields } from "./markdown";

const GITHUB_API = "https://api.github.com";
export const REPO_OWNER = "leonardo204";
const MAIN_REPO = "Portfolio";
const PROJECTS_DIR = "projects";
const GITHUB_TIMEOUT_MS = 30_000;

// GitHub API 는 User-Agent 가 없는 요청을 거부합니다.
const USER_AGENT = "portfoliolive-agent";

export interface MainMeta {
  title: string;
  description: string;
  category: string;
  technologies: string[];
  year: string;
}
export type MetaMap = Record<string, MainMeta>;

export interface ProjectData {
  repo: string;
  slug: string;
  readme: string;
  readme_en: string;
  category: string;
  technologies: string[];
  year: string;
  description: string;
  description_en: string;
  title_en: string;
  app_store_url: string;
  app_platforms: string[];
  app_icon_url: string;
  app_released_at: string;
  role: string;
  highlight: string;
  period: string;
  role_en: string;
  highlight_en: string;
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": USER_AGENT,
  };
}

/** 응답이 2xx 가 아니면 예외를 냅니다 (httpx raise_for_status 와 같습니다). */
async function getJson(url: string, token: string): Promise<any> {
  const resp = await fetch(url, {
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  if (!resp.ok) {
    await resp.body?.cancel();
    throw new Error(`GitHub ${resp.status}: ${url}`);
  }
  return resp.json();
}

/** base64 본문을 UTF-8 로 풉니다. 파이썬처럼 BOM 은 남기고 잘못된 바이트는 대체 문자로 바꿉니다. */
function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: false, ignoreBOM: true }).decode(bytes);
}

/** GitHub Contents API 로 파일 내용을 텍스트로 받습니다. */
async function fetchFileContent(token: string, path: string): Promise<string> {
  const data = await getJson(`${GITHUB_API}/repos/${REPO_OWNER}/${MAIN_REPO}/contents/${path}`, token);
  const content: string = data?.content ?? "";
  const encoding: string = data?.encoding ?? "base64";
  if (encoding === "base64") return decodeBase64Utf8(content);
  return content;
}

/** 이름 후보를 차례로 시도해 처음 읽힌 파일을 돌려줍니다. 모두 실패하면 빈 문자열입니다. */
async function fetchFirst(token: string, paths: string[]): Promise<string> {
  for (const p of paths) {
    try {
      return await fetchFileContent(token, p);
    } catch {
      continue;
    }
  }
  return "";
}

export interface PortfolioIndex {
  dirs: string[];
  metaMap: MetaMap;
  enMetaMap: MetaMap;
}

/**
 * projects/ 폴더 목록과 메인 README(한글, 영문) 메타데이터를 읽습니다.
 * 폴더 목록이나 한글 메인 README 를 못 읽으면 예외를 냅니다(동기화 전체 실패).
 */
export async function fetchPortfolioIndex(token: string): Promise<PortfolioIndex> {
  const items: any[] = await getJson(
    `${GITHUB_API}/repos/${REPO_OWNER}/${MAIN_REPO}/contents/${PROJECTS_DIR}`,
    token,
  );
  const dirs = items.filter((it) => it?.type === "dir").map((it) => String(it.name));
  log.info(`[GitHubFetcher] Found ${dirs.length} project directories`);

  // 메인 README (카테고리, 기술 정보용)
  const mainReadme = await fetchFileContent(token, "README.md");
  const metaMap = parseMainReadmeMetadata(mainReadme);

  // 영문 메인 README 도 같은 구조라 같은 파서로 영문 description, title 을 뽑습니다.
  let enMetaMap: MetaMap = {};
  for (const enName of ["README_EN.md", "README_en.md"]) {
    try {
      enMetaMap = parseMainReadmeMetadata(await fetchFileContent(token, enName));
      break;
    } catch (e) {
      log.warn(`[GitHubFetcher] 영문 메인 README(${enName}) 읽기 실패: ${(e as Error)?.message ?? e}`);
    }
  }

  return { dirs, metaMap, enMetaMap };
}

/** 프로젝트 폴더 하나의 README(한글, 영문)와 App Store 정보를 읽습니다. */
export async function fetchProject(
  token: string,
  dirName: string,
  metaMap: MetaMap,
  enMetaMap: MetaMap,
): Promise<ProjectData> {
  const base = `${PROJECTS_DIR}/${dirName}`;
  const readme = await fetchFirst(token, ["README.md", "readme.md", "Readme.md"].map((f) => `${base}/${f}`));
  const readmeEn = await fetchFirst(
    token,
    ["README_EN.md", "README_en.md", "readme_en.md"].map((f) => `${base}/${f}`),
  );

  const meta = metaMap[dirName];
  const enMeta = enMetaMap[dirName];

  // 출시한 앱이면 README 에 스토어 주소가 있습니다. 있으면 어느 기기용인지도 함께 확인합니다.
  const appStoreUrl = findAppStoreUrl(readme) || findAppStoreUrl(readmeEn);
  const app = await fetchAppStoreInfo(appStoreUrl);

  // 본문의 '- **역할**: 값' 같은 줄에서 역할, 성과, 기간을 읽습니다(관리 화면 값이 있으면 그 값이 우선).
  const ko = extractReadmeFields(readme, { role: ["역할"], highlight: ["성과"], period: ["기간"] });
  const en = extractReadmeFields(readmeEn, { role: ["Role"], highlight: ["Highlight"] });

  return {
    repo: dirName,
    slug: dirName,
    readme,
    readme_en: readmeEn,
    category: meta?.category ?? "",
    technologies: meta?.technologies ?? [],
    year: meta?.year ?? "",
    description: meta?.description ?? "",
    description_en: enMeta?.description ?? "",
    title_en: enMeta?.title ?? "",
    app_store_url: appStoreUrl,
    app_platforms: app.platforms,
    app_icon_url: app.icon_url,
    app_released_at: app.released_at,
    role: ko.role ?? "",
    highlight: ko.highlight ?? "",
    period: ko.period ?? "",
    role_en: en.role ?? "",
    highlight_en: en.highlight ?? "",
  };
}

const CATEGORY_KEYWORDS = ["AI", "Voice", "STB", "Middleware", "Personal", "Side", "Work", "Portfolio"];

/**
 * 메인 README 표에서 프로젝트별 메타데이터를 뽑습니다.
 * 링크 형식: [이름](./projects/dir-name/)
 */
export function parseMainReadmeMetadata(readme: string): MetaMap {
  const metaMap: MetaMap = {};
  let currentCategory = "";

  for (const line of readme.split("\n")) {
    // 헤더에서 카테고리 추출
    const h = /^#{1,4}\s+([^\n]+)/.exec(line);
    if (h) {
      const headerText = pyWsStrip(h[1]);
      if (CATEGORY_KEYWORDS.some((kw) => headerText.includes(kw))) currentCategory = headerText;
      continue;
    }

    const trimmed = pyWsStrip(line);
    if (!trimmed.startsWith("|")) continue;
    // 구분선은 건너뜁니다.
    if (/^\|[\s:\-|]+\|$/.test(trimmed)) continue;

    const cells = stripPipes(trimmed).split("|").map((c) => pyWsStrip(c));
    if (cells.length < 2) continue;

    cells.forEach((cell, cellIdx) => {
      const link = /\[([^\]]+)\]\(\.\/projects\/([^/)]+)\/?[^)]*\)/.exec(cell);
      if (!link) return;

      const displayName = pyWsStrip(link[1]);
      const dirName = pyWsStrip(link[2]);

      // description 은 다음 칸
      let description = "";
      if (cellIdx + 1 < cells.length) {
        description = cells[cellIdx + 1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
        description = description.replace(/[*_`]/g, "");
        // 비고(회사 프로젝트 등) 제거
        description = pyWsStrip(description.replace(/\([^\n]*?\)/g, ""));
      }

      // 기술 스택: 백틱으로 감싼 텍스트
      const techs: string[] = [];
      for (const c of cells) {
        for (const m of c.matchAll(/`([^`]+)`/g)) {
          if (/^[A-Za-z][A-Za-z0-9.\-+#\s]{0,25}$/.test(m[1])) techs.push(pyWsStrip(m[1]));
        }
      }

      // 연도: 표의 연도 칸을 먼저 보고, 없으면 섹션 헤더에서 찾습니다.
      // (Side Projects 섹션은 헤더에 연도가 없고 "연도" 칸에 프로젝트별 연도를 적습니다.)
      let year = "";
      for (const c of cells) {
        const cy = /^(\d{4}(?:-\d{4})?)$/.exec(pyWsStrip(c));
        if (cy) {
          year = cy[1];
          break;
        }
      }
      if (!year) {
        const ym = /\((\d{4}(?:-\d{4})?)\)/.exec(currentCategory);
        year = ym ? ym[1] : "";
      }

      metaMap[dirName] = {
        title: displayName,
        description,
        category: currentCategory,
        technologies: uniq(techs),
        year,
      };
    });
  }

  return metaMap;
}

/** 파이썬 s.strip("|") 와 같습니다. */
function stripPipes(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && s[start] === "|") start++;
  while (end > start && s[end - 1] === "|") end--;
  return s.slice(start, end);
}

/**
 * README 본문에서 App Store 제품 페이지 주소를 찾습니다. 여러 개면 맨 앞의 것을 씁니다.
 * 동기화할 때 가져와 첫 화면의 'App Store 출시' 묶음과 소개 문구의 앱 개수에 반영합니다.
 */
export function findAppStoreUrl(readme: string): string {
  if (!readme) return "";
  const m = /https:\/\/apps\.apple\.com\/[^\s)\]"'<>]+/.exec(readme);
  if (!m) return "";
  return pyRStrip(m[0], ".,;");
}

const APPSTORE_LOOKUP = "https://itunes.apple.com/lookup";

// 스토어가 돌려주는 기기 이름을 화면용 이름으로 바꿉니다. 표시 순서도 이 순서를 따릅니다.
const PLATFORM_ORDER = ["Mac", "iPhone", "iPad", "Apple Watch", "Apple TV", "Apple Vision"];

/** App Store 주소에서 앱 번호를 뽑습니다. .../id6806743562?mt=12 → 6806743562 */
function appStoreId(url: string): string {
  const m = /\/id(\d+)/.exec(url || "");
  return m ? m[1] : "";
}

/** 조회 결과 한 건에서 지원 기기 목록을 뽑습니다. */
function platformsFromItem(item: any): string[] {
  // 맥 전용 앱은 지원 기기 목록이 비어 있고 종류로만 구분됩니다.
  if (item?.kind === "mac-software") return ["Mac"];

  const found = new Set<string>();
  for (const device of item?.supportedDevices || []) {
    const name = String(device).toLowerCase();
    if (name.startsWith("iphone")) found.add("iPhone");
    else if (name.startsWith("ipad")) found.add("iPad");
    else if (name.startsWith("mac")) found.add("Mac");
    else if (name.includes("watch")) found.add("Apple Watch");
    else if (name.includes("appletv") || name.includes("apple tv")) found.add("Apple TV");
    else if (name.includes("vision")) found.add("Apple Vision");
  }
  return PLATFORM_ORDER.filter((p) => found.has(p));
}

export interface AppStoreInfo {
  platforms: string[];
  /** 앱 아이콘 주소(artworkUrl512, 없으면 artworkUrl100) */
  icon_url: string;
  /** 첫 출시 연월 "YYYY-MM" */
  released_at: string;
}

/**
 * App Store 에 이 앱이 어느 기기용인지, 아이콘과 첫 출시일을 한 번의 조회로 묻습니다.
 * README 의 태그(ios 등)는 저장소 분류용이라 실제와 다를 수 있어 스토어 값을 따로 받습니다.
 * 조회에 실패하면 빈 값을 돌려주고, 저장할 때 기존 값을 그대로 둡니다.
 */
export async function fetchAppStoreInfo(appStoreUrl: string): Promise<AppStoreInfo> {
  const info: AppStoreInfo = { platforms: [], icon_url: "", released_at: "" };
  const appId = appStoreId(appStoreUrl);
  if (!appId) return info;

  for (const country of ["kr", "us"]) {
    try {
      const url = `${APPSTORE_LOOKUP}?id=${encodeURIComponent(appId)}&country=${country}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!resp.ok) {
        await resp.body?.cancel();
        throw new Error(`HTTP ${resp.status}`);
      }
      const data: any = await resp.json();
      const results: any[] = data?.results || [];
      if (results.length > 0) {
        const item = results[0];
        if (!info.icon_url) info.icon_url = String(item?.artworkUrl512 || item?.artworkUrl100 || "");
        if (!info.released_at) {
          const rd = /^(\d{4}-\d{2})/.exec(String(item?.releaseDate || ""));
          if (rd) info.released_at = rd[1];
        }
        const platforms = platformsFromItem(item);
        if (platforms.length > 0) {
          info.platforms = platforms;
          return info;
        }
      }
    } catch (e) {
      log.warn(`[GitHubFetcher] App Store 조회 실패(${country}, ${appId}): ${(e as Error)?.message ?? e}`);
    }
  }
  // iTunes 조회 주소는 Cloudflare Worker 에서 부르면 Apple 이 403 으로 막습니다(2026-12 실측).
  // 그때는 App Store 앱 페이지에서 아이콘과 첫 출시일만 읽습니다. 기기 목록은 페이지 값이
  // 실제와 다를 때가 있어 읽지 않습니다(기존 값 유지).
  if (!info.icon_url || !info.released_at) {
    const page = await fetchAppPage(appId);
    if (!info.icon_url) info.icon_url = page.icon_url;
    if (!info.released_at) info.released_at = page.released_at;
  }
  return info;
}

/**
 * App Store 앱 페이지에서 아이콘과 첫 출시 연월을 읽습니다.
 *  - 아이콘: 페이지의 구조화 데이터(SoftwareApplication.image)를 512px 정사각형 주소로 바꿉니다.
 *  - 첫 출시: 버전 기록의 날짜 중 가장 이른 날짜입니다. 버전이 많으면 기록 일부만 나올 수 있어,
 *    저장할 때 기존 값이 있으면 기존 값을 그대로 둡니다.
 */
async function fetchAppPage(appId: string): Promise<{ icon_url: string; released_at: string }> {
  const out = { icon_url: "", released_at: "" };
  try {
    const resp = await fetch(`https://apps.apple.com/kr/app/id${encodeURIComponent(appId)}`, {
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15",
        "Accept-Language": "ko",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) {
      await resp.body?.cancel();
      throw new Error(`HTTP ${resp.status}`);
    }
    const html = await resp.text();
    for (const m of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
      try {
        const j: any = JSON.parse(m[1]);
        if (j?.["@type"] === "SoftwareApplication" && typeof j.image === "string") {
          out.icon_url = j.image.replace(/\/[^/]+$/, "/512x512bb.png");
          break;
        }
      } catch {
        // 다른 구조화 데이터는 건너뜁니다.
      }
    }
    const dates = [...html.matchAll(/<time datetime="(\d{4}-\d{2})-\d{2}/g)].map((m) => m[1]).sort();
    if (dates.length > 0) out.released_at = dates[0];
  } catch (e) {
    log.warn(`[GitHubFetcher] App Store 앱 페이지 조회 실패(${appId}): ${(e as Error)?.message ?? e}`);
  }
  return out;
}

/**
 * 로그인 없이 저장소 주소를 열어 봅니다. 200 이면 공개, 404 면 비공개입니다.
 * 토큰을 붙이면 비공개 저장소도 200 이 나오므로 일부러 인증 없이 부릅니다.
 * 네트워크 오류나 그 밖의 코드는 판단을 미루고 null 을 돌려줍니다(기존 값 유지).
 */
export async function isPublicRepo(url: string): Promise<boolean | null> {
  if (!url || !url.includes("github.com")) return null;
  try {
    const resp = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    if (resp.status === 200) return true;
    if (resp.status === 404) return false;
  } catch {
    // 판단 보류
  }
  return null;
}
