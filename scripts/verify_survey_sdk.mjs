#!/usr/bin/env node
/**
 * Two-Step Prior-Art Scout & Evidence-Backed Survey Verifier powered by `@openai/codex-sdk`.
 *
 * Step 1 (Scene-Locked, Unanchored Blind Scout):
 *   Runs in a separate thread with `workingDirectory` pointed at an empty temporary directory
 *   and receives ONLY the user's raw idea/requirement (plus optional explicit user constraints,
 *   while withholding the draft survey) to avoid candidate anchoring—while locking `scene_boundary`
 *   upfront so literal-keyword off-scene noise (e.g., consumer entertainment tools when scouting
 *   enterprise workplace tools) is explicitly excluded before route grouping.
 *
 * Step 2 (Fact-Auditing Cross-Check with Anti-Derailment Guardrails):
 *   Focuses Codex on its sharpest strengths (catching doc/parameter errors, enterprise paywall
 *   traps, archived repos, unverified rumor pricing, and genuine same-scene blind spots) while
 *   guarding against three reviewer biases:
 *     1) Anti-Over-Engineering (`simplicity_and_maintenance_check`): external API variety never
 *        justifies telling a team to maintain 3-4 parallel pipelines when 1 simple path works.
 *     2) Anti-Streetlight Effect (`crawler_blocked_targets` + `审阅端抓取受阻`): 403/CAPTCHA/login
 *        walls on Codex's crawler must never be treated as "claim unsupported / delete from draft".
 *     3) Scene Relevance Gate (`scene_fit`): off-scene literal matches cannot enter main routes.
 *
 * Default configuration & 3-Tier Streamed Watchdog:
 *   Auto-detects latest `gpt-*-astra` + `max` (true highest single-agent reasoning depth; avoids
 *   `ultra` which downgrades API reasoning to `xhigh` and fans out 3+ full-size subagents per step)
 *   from `~/.codex/models_cache.json`, with `[agents].enabled = false` + `shell_tool = false` enforced
 *   in an isolated clean-room `CODEX_HOME`.
 *   Uses `thread.runStreamed()` with three distinct timers per step instead of a blind fixed cutoff:
 *     1) Startup Handshake (`--startup-timeout-ms`, default 90s): fails fast if Codex fails to start.
 *     2) Sliding Activity/Idle Timeout (`--idle-timeout-ms`, default 20m): resets on every streamed
 *        event (web search, tool/subagent item, reasoning item), so active >15m `max` runs are
 *        never cut off mid-flight, while silent 10-15m final synthesis passes are safely tolerated.
 *     3) Max Wall-Clock Safety Cap (`--max-timeout-ms`, default 90m per step; `0` = unlimited):
 *        guards only against infinite runaway loops.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync, execFileSync, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

async function loadCodexSdk() {
  try {
    return await import("@openai/codex-sdk");
  } catch {
    const globalRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
    const entry = path.join(globalRoot, "@openai", "codex-sdk", "dist", "index.js");
    if (!fs.existsSync(entry)) {
      throw new Error(
        "Cannot locate `@openai/codex-sdk`. Install via `npm install -g @openai/codex-sdk`."
      );
    }
    return await import(pathToFileURL(entry).href);
  }
}

function compareVersionTuples(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

const EFFORT_RANK = {
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
  persistent: 6.5,
  ultra: 7,
};

// `persistent` ("Keep working on long-running tasks") is recognized as a valid opt-in effort
// (`--reasoning-effort persistent`) without triggering unknown-effort warnings, while automatic
// selection defaults to `max` so routine two-step audits finish briskly in ~18-22 minutes.
const OPT_IN_LONG_HORIZON_EFFORTS = new Set(["persistent"]);

const DEFAULT_STARTUP_TIMEOUT_MS = 90000; // 90s handshake check
const DEFAULT_IDLE_TIMEOUT_MS = 1200000; // 20m sliding inactivity window (resets on every event)
const DEFAULT_MAX_WALL_TIMEOUT_MS = 5400000; // 90m per-step hard safety cap (0 = unlimited)
const WEEKLY_RESET_MIN_REMAINING_SEC = (2 * 24 + 12) * 3600; // 216,000s = 60h = 2天12小时
const WEEKLY_WINDOW_MIN_DURATION_MINS = 4320; // >= 3 days identifies weekly bucket (standard = 10080 mins = 7d)

function parseNonNegativeInt(rawVal, fallback) {
  const n = Number.parseInt(String(rawVal ?? ""), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const DELEGATING_EFFORT_DESC_RE =
  /\b(delegat\w*|sub-?agents?|multi-?agents?|swarm|parallel\s+agents?)\b/i;

function isDelegatingSwarmEffort(levelEntry) {
  const name = String(
    typeof levelEntry === "string" ? levelEntry : levelEntry?.effort || ""
  )
    .toLowerCase()
    .trim();
  const desc = String(typeof levelEntry === "object" ? levelEntry?.description || "" : "");
  return name === "ultra" || DELEGATING_EFFORT_DESC_RE.test(desc);
}

function pickMaxSingleAgentEffort(supportedLevels) {
  // Filters out delegating swarm levels (such as `ultra`: "Maximum reasoning with automatic task
  // delegation" or future equivalents in `models_cache.json`), preferring the highest KNOWN
  // single-model reasoning tier (`max > xhigh > high > medium > low > minimal`). Unknown future
  // tier names never outrank known `max` automatically; they are used only if no known tier exists.
  if (!Array.isArray(supportedLevels) || supportedLevels.length === 0) {
    return "max";
  }
  const knownNonDelegating = [];
  const unknownNonDelegating = [];
  for (let idx = 0; idx < supportedLevels.length; idx++) {
    const item = supportedLevels[idx];
    const name = String(typeof item === "string" ? item : item?.effort || "")
      .toLowerCase()
      .trim();
    if (!name || isDelegatingSwarmEffort(item) || OPT_IN_LONG_HORIZON_EFFORTS.has(name)) continue;
    const knownRank = EFFORT_RANK[name];
    if (knownRank !== undefined) {
      knownNonDelegating.push({ name, idx, rank: knownRank });
    } else {
      unknownNonDelegating.push({ name, idx });
    }
  }
  if (knownNonDelegating.length > 0) {
    knownNonDelegating.sort((a, b) => b.rank - a.rank || b.idx - a.idx);
    return knownNonDelegating[0].name;
  }
  if (unknownNonDelegating.length > 0) {
    return unknownNonDelegating[unknownNonDelegating.length - 1].name;
  }
  return "max";
}

function getBaseCodexHome() {
  return process.env.CODEX_HOME
    ? path.resolve(process.env.CODEX_HOME)
    : path.join(os.homedir(), ".codex");
}

function detectCodexAuthMode(baseCodexHome = getBaseCodexHome()) {
  if (process.env.OPENAI_API_KEY && String(process.env.OPENAI_API_KEY).trim()) {
    return "api_key";
  }
  const authPath = path.join(baseCodexHome, "auth.json");
  if (fs.existsSync(authPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(authPath, "utf8"));
      if (raw?.OPENAI_API_KEY && !raw?.tokens) return "api_key";
      return "chatgpt_oauth";
    } catch {
      return "chatgpt_oauth";
    }
  }
  return "unknown";
}

function isModelRetired(modelObj, nowMs = Date.now(), authMode = "chatgpt_oauth") {
  if (!modelObj) return true;
  // In Codex `openai_models.rs`, `supported_in_api === false` only filters API-key mode,
  // whereas ChatGPT OAuth (`plus`/`pro`/`team`) sessions retain ChatGPT-only models.
  if (authMode === "api_key" && modelObj.supported_in_api === false) return true;
  const slug = String(modelObj.slug || modelObj.id || modelObj.name || "").toLowerCase();
  if (/^gpt-(?:4|5|6\.0)(?:[-.]|$)/.test(slug)) return true;
  const retireIso = modelObj.upgrade?.retirement_at;
  if (retireIso) {
    const ts = Date.parse(retireIso);
    if (Number.isFinite(ts) && ts <= nowMs) return true;
  }
  return false;
}

function summarizeModelLevels(modelObj, fallbackEfforts) {
  const rawLevels =
    Array.isArray(modelObj?.supported_reasoning_levels) &&
    modelObj.supported_reasoning_levels.length > 0
      ? modelObj.supported_reasoning_levels
      : fallbackEfforts;
  const supportedEfforts = rawLevels
    .map((x) => (typeof x === "string" ? x : x?.effort))
    .filter(Boolean)
    .map((s) => String(s).toLowerCase().trim());
  const delegatingEfforts = rawLevels
    .filter((x) => isDelegatingSwarmEffort(x))
    .map((x) => String(typeof x === "string" ? x : x?.effort).toLowerCase().trim());
  if (!delegatingEfforts.includes("ultra")) delegatingEfforts.push("ultra");
  const unknownEfforts = supportedEfforts.filter(
    (e) => EFFORT_RANK[e] === undefined && !delegatingEfforts.includes(e)
  );
  return {
    supportedEfforts,
    delegatingEfforts,
    unknownEfforts,
    maxReasoningEffort: pickMaxSingleAgentEffort(rawLevels),
  };
}

function resolveLatestAstraModel(requestedModel = null) {
  const fallback = {
    model: "gpt-6.2-astra",
    maxReasoningEffort: "max",
    supportedEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
    delegatingEfforts: ["ultra"],
    unknownEfforts: [],
    lightweightSubagentModel: null,
  };
  const baseHome = getBaseCodexHome();
  const authMode = detectCodexAuthMode(baseHome);
  const cachePath = path.join(baseHome, "models_cache.json");
  try {
    if (!fs.existsSync(cachePath)) {
      const manualModel =
        requestedModel && requestedModel !== "auto" ? requestedModel.trim() : fallback.model;
      return {
        ...fallback,
        model: manualModel,
        authMode,
        source: "fallback (models_cache.json not found)",
      };
    }
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    const models = Array.isArray(raw) ? raw : raw.models || [];
    const nowMs = Date.now();
    const activeModels = models.filter((m) => !isModelRetired(m, nowMs, authMode));

    // Identify a lightweight active model (`*-sol` / `*-luna` / `*-mini`) as a blast-shield fallback
    let lightweightSubagentModel = null;
    for (const suffix of ["sol", "luna", "mini"]) {
      const re = new RegExp(`^gpt-(\\d+(?:\\.\\d+)*)-${suffix}$`, "i");
      const lightMatches = activeModels
        .map((m) => {
          const slug = String(m.slug || m.id || m.name || "");
          const mm = slug.match(re);
          return mm
            ? { slug, verTuple: mm[1].split(".").map((n) => parseInt(n, 10) || 0) }
            : null;
        })
        .filter(Boolean)
        .sort((a, b) => compareVersionTuples(b.verTuple, a.verTuple));
      if (lightMatches.length > 0) {
        lightweightSubagentModel = lightMatches[0].slug;
        break;
      }
    }

    // If caller explicitly passed `--model <slug_or_shorthand>`, resolve THAT model's effort table!
    if (requestedModel && requestedModel !== "auto") {
      const normKey = (s) => String(s || "").toLowerCase().replace(/[\s_-]+/g, "").trim();
      const reqNorm = normKey(requestedModel);
      let matchedObj = null;
      if (reqNorm === "astra" || reqNorm === "sol" || reqNorm === "luna") {
        const famRe = new RegExp(`^gpt-(\\d+(?:\\.\\d+)*)-${reqNorm}$`, "i");
        const famHits = activeModels
          .map((m) => {
            const slug = String(m.slug || m.id || m.name || "");
            const mm = slug.match(famRe);
            return mm
              ? { m, verTuple: mm[1].split(".").map((n) => parseInt(n, 10) || 0) }
              : null;
          })
          .filter(Boolean)
          .sort((a, b) => compareVersionTuples(b.verTuple, a.verTuple));
        matchedObj = famHits[0]?.m || null;
      } else {
        matchedObj =
          activeModels.find((m) => {
            const slug = String(m.slug || m.id || m.name || "");
            return (
              slug.toLowerCase() === requestedModel.trim().toLowerCase() ||
              normKey(slug) === reqNorm
            );
          }) || null;
      }
      if (matchedObj) {
        const chosenSlug = String(matchedObj.slug || matchedObj.id || requestedModel.trim());
        const lvl = summarizeModelLevels(matchedObj, fallback.supportedEfforts);
        return {
          model: chosenSlug,
          displayName: matchedObj.display_name || chosenSlug,
          ...lvl,
          lightweightSubagentModel,
          authMode,
          source: "~/.codex/models_cache.json (matched override)",
        };
      }
      return {
        ...fallback,
        model: requestedModel.trim(),
        lightweightSubagentModel,
        authMode,
        source: "cli_override (unlisted in models_cache.json)",
      };
    }

    const candidates = [];
    for (const m of activeModels) {
      const slug = String(m.slug || m.id || m.name || "");
      const match = slug.match(/^gpt-(\d+(?:\.\d+)*)-astra$/i);
      if (!match) continue;
      const verTuple = match[1].split(".").map((n) => parseInt(n, 10) || 0);
      const lvl = summarizeModelLevels(m, fallback.supportedEfforts);
      candidates.push({
        slug,
        displayName: m.display_name || slug,
        verTuple,
        ...lvl,
      });
    }

    // Future-proof fallback: if a future GPT generation drops the `-astra` suffix altogether
    // (e.g., `gpt-7` or `gpt-7-pro`), select the highest-priority visible active model in cache.
    if (candidates.length === 0) {
      const genericVisible = activeModels
        .filter((m) => m.visibility === "list" && (m.slug || m.id))
        .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
      if (genericVisible.length > 0) {
        const top = genericVisible[0];
        const chosenSlug = String(top.slug || top.id);
        const lvl = summarizeModelLevels(top, fallback.supportedEfforts);
        return {
          model: chosenSlug,
          displayName: top.display_name || chosenSlug,
          ...lvl,
          lightweightSubagentModel,
          authMode,
          source: "~/.codex/models_cache.json (priority-top fallback)",
          allFound: genericVisible.map((c) => String(c.slug || c.id)),
        };
      }
      return {
        ...fallback,
        lightweightSubagentModel,
        authMode,
        source: "fallback (no active models in cache)",
      };
    }

    candidates.sort((x, y) => compareVersionTuples(y.verTuple, x.verTuple));
    const best = candidates[0];
    return {
      model: best.slug,
      displayName: best.displayName,
      maxReasoningEffort: best.maxReasoningEffort,
      supportedEfforts: best.supportedEfforts,
      delegatingEfforts: best.delegatingEfforts,
      unknownEfforts: best.unknownEfforts,
      lightweightSubagentModel,
      authMode,
      source: "~/.codex/models_cache.json",
      allFound: candidates.map((c) => c.slug),
    };
  } catch (err) {
    return { ...fallback, authMode, source: `fallback (${err.message || err})` };
  }
}

const VERIFICATION_STATUS_ENUM = [
  "已核查",
  "部分核查",
  "审阅端访问受阻(403/防爬/登录墙)",
  "链接失效或已迁移(404/需查新入口)",
  "未能核查",
];

const BLIND_SCOUT_SCHEMA = {
  type: "object",
  properties: {
    scene_boundary: {
      type: "object",
      description:
        "在发散检索前先界定用户的核心业务场域与真实约束前提（放开载体形态，严禁跨场域字面发散跑题；同时严格区分用户明示语境与模糊短句暂定语境）。",
      properties: {
        arena_basis: {
          type: "string",
          enum: [
            "用户原话或前文约束已明示",
            "短句语境未定(聚焦共性检索任务并标明待确认分叉)",
          ],
          description:
            "如实标明场域界定依据：严禁把模型自行猜测的场景伪装成用户明确要求。",
        },
        core_arena: {
          type: "string",
          description:
            "按『目标使用者 + 处理的资料性质 + 核心任务约束』界定场域（例如前文已明确企业搜索时写『依据前文：企业协同办公 IM 与带权限管控的知识检索』；若仅为孤立模糊短句则写明共性任务范围与待确认分叉）。",
        },
        excluded_off_scene_traps: {
          type: "array",
          items: { type: "string" },
          description:
            "字面关键词相近但目标人群/资料约束完全错位、本轮主动排除不展开的方向清单（按任务与资料性质排除而非盲目拉黑品牌，例如企业办公知识检索下主动排除个人相册搜生活照、亲友聊旅游攻略等娱乐功能）。",
        },
      },
      required: ["arena_basis", "core_arena", "excluded_off_scene_traps"],
      additionalProperties: false,
    },
    task_deconstruction: {
      type: "string",
      description: "剥离用户预设产品外壳与可能过时的具体手段词后，在核心业务场域内提炼出的真实底层核心诉求（Task）、输入、期望结果与关键条件。",
    },
    paradigm_freshness_check: {
      type: "object",
      description:
        "对照当前年份月份，专门检验用户提问中顺带点名的协作方式/技术做法是否已经过时退潮，以及当前时点行业真正主流的更优做法是什么（严防顺着两年前的旧说法找出一堆落伍方案）。",
      properties: {
        named_method_status: {
          type: "string",
          enum: [
            "用户未预设具体做法词",
            "所提做法在当前时点仍属主流有效",
            "所提做法已明显退潮或已被更优新方案替代",
          ],
        },
        evolution_verdict: {
          type: "string",
          description:
            "用直白大白话给出明确时效结论：若用户提到的方式已是过去式（如一两年前流行但现已不适用），直接点明原因、退潮时间线及当前真正更好的主流替代做法；若仍有效也说明近一年演进变化。",
        },
      },
      required: ["named_method_status", "evolution_verdict"],
      additionalProperties: false,
    },
    search_coverage_note: {
      type: "string",
      description: "如实说明本轮盲搜实际覆盖了哪些检索方向，以及哪些来源因防爬/登录墙受限或未查到。",
    },
    mechanism_routes: {
      type: "array",
      description:
        "仅在 scene_boundary.core_arena 核心场域内，按『具体是怎么解决问题的』归纳实际发现的路线（按真实发现数量归纳，绝不强拆凑数，严禁把 excluded_off_scene_traps 中的场域外案例塞入路线冲淡主线），并将实现形态（SaaS/开源仓库/大软件内置功能/插件/接口协议/脚本工作流）作为载体标签。",
      items: {
        type: "object",
        properties: {
          mechanism_route: {
            type: "string",
            description: "直白大白话做法名称（例如：按时间窗口总结 / 统一调底层检索接口返回原文片段）。",
          },
          form_factors: {
            type: "array",
            items: { type: "string" },
            description: "承载该做法的现实形态标签列表。",
          },
          how_it_works: { type: "string" },
          representative_prior_art: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                form_factor: { type: "string" },
                source_url: { type: "string" },
                observed_progress: {
                  type: "string",
                  description:
                    "可观测成果证据且必须带明确时间（YYYY-MM），如：2026-02 上线内置功能（2026-11 核验现行可用） / 2026-10 发布 v0.9 开源代码 / 2025-08 旧功能现已下线或被替代；严禁不写年月。",
                },
              },
              required: ["name", "form_factor", "source_url", "observed_progress"],
              additionalProperties: false,
            },
          },
        },
        required: ["mechanism_route", "form_factors", "how_it_works", "representative_prior_art"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "scene_boundary",
    "task_deconstruction",
    "paradigm_freshness_check",
    "search_coverage_note",
    "mechanism_routes",
  ],
  additionalProperties: false,
};

const INTENT_ALIGNMENT_SCHEMA = {
  type: "object",
  properties: {
    core_purpose_understanding: {
      type: "string",
      description:
        "用 2~3 句直白现代汉语复述本次调研真正要解决的核心目的：目标使用者是谁、处理什么资料、最终要帮用户拍板哪一个具体决定。",
    },
    confirmed_boundaries_and_exclusions: {
      type: "array",
      items: { type: "string" },
      description:
        "本次必须遵守的硬前提与主动排除的跨场域跑题方向（包括不引入无关企业立项审批模板、不劝团队并存维护多套复杂方案）。",
    },
    method_hypothesis_vs_true_goal: {
      type: "string",
      description:
        "剥离用户原话中顺带提到的预设技术词或旧做法（将其列为待检验时效的假设）与真正要解决的底层业务目的。",
    },
    proposed_search_and_review_framework: {
      type: "array",
      items: { type: "string" },
      description:
        "接下来拟执行的盲搜与初稿评审框架（准备覆盖哪些软件自带功能/现成产品/开源形态，以及按什么标准评判直接用现成还是自研增量、核查 YYYY-MM 时效与隐藏付费墙）。",
    },
  },
  required: [
    "core_purpose_understanding",
    "confirmed_boundaries_and_exclusions",
    "method_hypothesis_vs_true_goal",
    "proposed_search_and_review_framework",
  ],
  additionalProperties: false,
};

const CROSS_AUDIT_SCHEMA = {
  type: "object",
  properties: {
    core_purpose_alignment: {
      type: "object",
      description:
        "在核验报告开头明确输出你对本次核心目的与评审框架的理解，并判断主模型初稿是否紧扣经用户人工确认的核心目的。",
      properties: {
        core_purpose_understanding: {
          type: "string",
          description: "清晰复述本次调研经用户确认的核心目的与拍板标准。",
        },
        active_review_framework: {
          type: "array",
          items: { type: "string" },
          description: "本轮实际执行的核查框架与评判准则（若主模型传入了审前纠偏说明，一并体现）。",
        },
        draft_purpose_verdict: {
          type: "string",
          enum: [
            "初稿紧扣已确认核心目的",
            "初稿局部偏离核心目的需拉回",
            "初稿被预设旧做法框住需纠偏",
          ],
        },
      },
      required: [
        "core_purpose_understanding",
        "active_review_framework",
        "draft_purpose_verdict",
      ],
      additionalProperties: false,
    },
    overall_verdict: {
      type: "string",
      description:
        "用顺畅好懂的日常大白话，围绕『核心事实/参数/付费墙边界准不准、同场景下有没有漏掉更省事的现成做法、价值判断有没有守住简单好维护原则、借鉴设计能不能落地』给出总评，禁止干瘪电报碎句或生造黑话。",
    },
    audit_coverage: {
      type: "object",
      description:
        "如实记录本轮核验的实际完成范围、审阅端爬虫被拦清单与未核实缺口。严禁把未检查说成没问题，也严禁把『审阅端防爬/登录墙受阻』歪曲成『初稿缺乏依据』。",
      properties: {
        coverage_status: {
          type: "string",
          enum: ["已完成核查", "部分核查", "未能核查"],
        },
        checked_targets: {
          type: "array",
          items: { type: "string" },
          description: "本次已实际打开权威页面或源码完成核查的候选项目、路线或关键声明清单。",
        },
        crawler_blocked_targets: {
          type: "array",
          items: { type: "string" },
          description:
            "因 HTTP 403/429、人机验证、登录墙或本审阅工具网络限制未能读到正文的页面与事项（注意：404 属于链接失效或迁移而非防爬受阻，请归入 unchecked_or_failed_targets 或核查新入口；审阅端访问受阻严禁直接等同于初稿事实错误）。",
        },
        unchecked_or_failed_targets: {
          type: "array",
          items: { type: "string" },
          description: "因缺少公开官方资料（如企业内部询价）或检索预算限制尚未完成核查的其他事项。",
        },
      },
      required: [
        "coverage_status",
        "checked_targets",
        "crawler_blocked_targets",
        "unchecked_or_failed_targets",
      ],
      additionalProperties: false,
    },
    value_review: {
      type: "object",
      description:
        "专项复核初稿中的『对当前需求的价值判断』。坚守『单一极简方案优先』：外部大厂同时提供多种接口绝不等于业务团队应在内部并存维护多套实现路径；若原判断极简克制且能走通核心需求，明确支持维持原判断，绝不搞多方案和稀泥。",
      properties: {
        verification_status: {
          type: "string",
          enum: VERIFICATION_STATUS_ENUM,
        },
        verdict: {
          type: "string",
          enum: [
            "维持原价值判断",
            "存在更简单一方案可替代初稿选型",
            "高估自建价值(现成或组合方案已够用)",
            "低估采用阻碍(现成方案违反关键条件或隐性成本高)",
            "建议过度复杂化(应收敛回单一极简主方案)",
            "证据不足需先小步试跑",
          ],
        },
        existing_option_check: {
          type: "string",
          description:
            "在同核心业务场域内双向核对：① 针对初稿自行选定的方案，是否存在另一个同样只需维护一套、但更省事的现成功能或更简实现？② 初稿推荐的方案是否违反了用户明确条件，或漏看了企业版付费墙/参数行为限制？",
        },
        simplicity_and_maintenance_check: {
          type: "string",
          description:
            "维护复杂度把关：区分『用户已拍板的极简红线（须尊重，仅查硬坑）』与『初稿自行选定的实现（允许推荐更简单的单一替代方案）』；但无论哪种情况，外部平台提供多种接口绝不构成让团队同时并存维护 3～4 套实现路径的理由，除非单一方案在明确硬约束上彻底走不通。",
        },
        marginal_build_value_note: {
          type: "string",
          description:
            "具体评估：若自己再多做一步，到底改善了哪项核心任务结果、要多承担什么配置或维护负担，以及先做什么最小试用就能决定是否停手。",
        },
        recommended_adjustment: {
          type: "string",
          description:
            "对报告『对当前需求的价值判断』段落的保留或修订建议（不得因审阅端防爬受阻要求删减初稿结论，也不得把果断正确的单一方案和稀泥成多套并存拼盘）。",
        },
      },
      required: [
        "verification_status",
        "verdict",
        "existing_option_check",
        "simplicity_and_maintenance_check",
        "marginal_build_value_note",
        "recommended_adjustment",
      ],
      additionalProperties: false,
    },
    missed_routes_and_prior_art: {
      type: "array",
      description:
        "对比盲搜结果与初稿，真正被初稿遗漏的重要做法、成熟工具内置能力或有明确跨界微交互迁移价值的先例。纯偏题的场域错位噪音（如问企业办公搜索却拉出个人相册搜图/聊旅游）严禁放入本数组（原始盲搜 JSON 已留档）；若无有效遗漏请返回空数组。",
      items: {
        type: "object",
        properties: {
          mechanism_or_item: { type: "string" },
          form_factor: { type: "string" },
          placement_decision: {
            type: "string",
            enum: [
              "同核心场域关键漏检->可入前两章主线并附详情",
              "同核心场域同类补充->仅归入第四部分详情(不改主线)",
              "跨场域具体微交互可迁移->仅限压入3.2单张借鉴卡(禁入前两章主线与3.1)",
              "偏离核心场域->丢弃不合入",
            ],
            description:
              "唯一去向裁决（消除场域判断与合入位置自相矛盾）：只有同核心场域关键漏检可进主线；跨场域仅具体任务动作可迁移时整篇最多留 1 张 3.2 卡片；偏题项应直接不放入或标丢弃由程序自动过滤。",
          },
          source_url: { type: "string" },
          supported_claim: {
            type: "string",
            description: "该来源实际支持的具体事实（不可超出页面证据推断）。",
          },
          verification_status: {
            type: "string",
            enum: VERIFICATION_STATUS_ENUM,
          },
          why_valuable: { type: "string" },
        },
        required: [
          "mechanism_or_item",
          "form_factor",
          "placement_decision",
          "source_url",
          "supported_claim",
          "verification_status",
          "why_valuable",
        ],
        additionalProperties: false,
      },
    },
    adoption_reality_check: {
      type: "array",
      description:
        "对初稿主要候选的硬事实核验：重点抓参数/机制理解错误（如子代理是否继承上下文）、关键功能是否锁在企业付费版、仓库是否已归档停更、报价是否属无官方出处的网传数字。",
      items: {
        type: "object",
        properties: {
          candidate: { type: "string" },
          verification_status: {
            type: "string",
            enum: VERIFICATION_STATUS_ENUM,
          },
          source_url: {
            type: "string",
            description: "实际核对的官方文档、README、定价页或 Issue 链接；若审阅端抓取受阻写明受阻状态与 URL。",
          },
          supported_claim: {
            type: "string",
            description:
              "先用大白话直白讲清该来源实际证实了什么能力边界、参数行为或收费限制，再附具体版本/条款细节；抓取受阻时如实写受阻原因，禁止脑补。",
          },
          recommended_tier: {
            type: "string",
            enum: ["可直接试用", "配置或组合后可用", "需要改造", "主要用于参考", "尚待核实"],
          },
          audit_note: {
            type: "string",
            description: "用通俗大白话说明对用户的实际适配影响、省事程度或隐性代价。",
          },
        },
        required: [
          "candidate",
          "verification_status",
          "source_url",
          "supported_claim",
          "recommended_tier",
          "audit_note",
        ],
        additionalProperties: false,
      },
    },
    evidence_and_rigor_issues: {
      type: "array",
      description:
        "核查初稿中的真实事实硬伤与逻辑问题（严禁把『审阅端 403/登录墙未抓到页面』当作初稿无依据填入此处！此处只填已打开权威来源证实写错的硬伤，如参数写反、漏看企业版付费墙、引用非官方网传报价、无据百分比、生造黑话或跨场域跑题凑数）。",
      items: {
        type: "object",
        properties: {
          issue_type: {
            type: "string",
            enum: [
              "功能参数或机制行为与官方文档相反",
              "漏看企业版付费墙或权限/许可证限制",
              "引用无官方出处的网传报价或失实数据",
              "时间缺失或把过时方案当当前趋势",
              "被用户预设旧词框死未指出更优新方向",
              "热度或活跃度替代成果证据",
              "文档判断冒充实测",
              "单源吐槽泛化或臆测停更原因",
              "混淆已证实不支持与未找到支持证据",
              "用外延理想能力苛求核心需求匹配度",
              "未区分替代路线与互补能力分布",
              "跨场域字面凑数冲淡主线",
              "忽视维护成本建议多套方案并存和稀泥",
              "Mermaid图画成了自身检索流程而非外部探索版图",
              "多产品合并同行掩盖各自限制",
              "误删高参考价值先例",
              "无依据百分比或凑数硬推",
              "无依据夸大自建价值或把未查到当市场空白",
              "生造术语黑话导致路线或细节难以读懂",
              "段落过长成文字墙或表格单格堆砌小作文",
              "借鉴描述过于空泛",
            ],
          },
          claim_in_draft: { type: "string" },
          source_or_basis: {
            type: "string",
            description: "人话先行，硬证据跟后：第一句先用大白话说清到底哪里不对、有什么影响，后面再跟官方文档链接或源码依据。",
          },
          suggested_fix: {
            type: "string",
            description: "用直白好懂的大白话给出具体怎么改。",
          },
        },
        required: ["issue_type", "claim_in_draft", "source_or_basis", "suggested_fix"],
        additionalProperties: false,
      },
    },
    concrete_borrowing_chains: {
      type: "array",
      description:
        "补充或改写具体可执行的思路拓宽方案（按需提供，无新增不硬凑），严格遵循：来自哪个先例（附来源） → 借鉴什么具体设计/能力 → 怎样迁移用于用户核心场景需求 → 哪部分属于尚未验证的新推测。",
      items: { type: "string" },
    },
  },
  required: [
    "core_purpose_alignment",
    "overall_verdict",
    "audit_coverage",
    "value_review",
    "missed_routes_and_prior_art",
    "adoption_reality_check",
    "evidence_and_rigor_issues",
    "concrete_borrowing_chains",
  ],
  additionalProperties: false,
};

function currentYearMonthStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function extractProviderConfigLines(rawToml) {
  if (!rawToml || typeof rawToml !== "string") return "";
  const lines = rawToml.split(/\r?\n/);
  const keptTop = [];
  const keptSections = [];
  let currentSection = null;
  let keepCurrentSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const secMatch = trimmed.match(/^\[+([^\]]+)\]+$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      keepCurrentSection = /^model_providers(\.|$)/i.test(currentSection);
      if (keepCurrentSection) {
        keptSections.push(line);
      }
      continue;
    }
    if (!currentSection) {
      const keyMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\s*=/);
      if (keyMatch) {
        const key = keyMatch[1];
        if (
          key === "openai_base_url" ||
          key === "model_provider" ||
          key === "ca_certificate" ||
          key === "https_proxy" ||
          key === "http_proxy"
        ) {
          keptTop.push(line);
        }
      }
    } else if (keepCurrentSection) {
      keptSections.push(line);
    }
  }

  return [...keptTop, ...(keptSections.length > 0 ? ["", ...keptSections] : [])].join("\n");
}

let cachedBinaryProbe = null;

function readBinaryVersionInfo(binPath) {
  try {
    const out = execFileSync(binPath, ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 2500,
    }).trim();
    const m = out.match(/(\d+\.\d+\.\d+)(?:-([A-Za-z0-9.-]+))?/);
    if (!m) return { binPath, tuple: [0, 0, 0], isPrerelease: true, raw: out };
    return {
      binPath,
      tuple: m[1].split(".").map((n) => parseInt(n, 10) || 0),
      isPrerelease: Boolean(m[2]),
      raw: out,
    };
  } catch {
    return null;
  }
}

function resolveCodexBinaryPath(CodexClass) {
  let sdkBin = null;
  if (CodexClass) {
    try {
      const inst = new CodexClass();
      const direct = inst?.exec?.executablePath || inst?._exec?.executablePath;
      if (direct && fs.existsSync(direct)) {
        sdkBin = direct;
      } else {
        for (const k of Object.keys(inst)) {
          const v = inst[k];
          if (v && typeof v === "object" && typeof v.executablePath === "string" && fs.existsSync(v.executablePath)) {
            sdkBin = v.executablePath;
            break;
          }
        }
      }
    } catch {
      // Ignore SDK internal constructor changes
    }
  }
  let pathBin = null;
  try {
    const locator = process.platform === "win32" ? "where" : "which";
    const out = execFileSync(locator, ["codex"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 2000,
    })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (out && fs.existsSync(out)) pathBin = out;
  } catch {
    // Ignore missing global codex
  }
  if (sdkBin && pathBin && path.resolve(sdkBin) !== path.resolve(pathBin)) {
    const sdkVer = readBinaryVersionInfo(sdkBin);
    const pathVer = readBinaryVersionInfo(pathBin);
    if (sdkVer && pathVer) {
      const cmp = compareVersionTuples(pathVer.tuple, sdkVer.tuple);
      // Prefer significantly newer global CLI when SDK lags behind; on equal X.Y.Z prefer stable SDK binary
      if (cmp > 0 && !pathVer.isPrerelease) return pathBin;
      if (cmp > 0 && sdkVer.tuple[1] + 2 <= pathVer.tuple[1]) return pathBin;
    }
  }
  return sdkBin || pathBin || "codex";
}

function probeCodexBinaryCapabilities(codexBin = "codex") {
  if (cachedBinaryProbe && cachedBinaryProbe.codexBin === codexBin) {
    return cachedBinaryProbe;
  }
  const features = new Map();
  let versionStr = "unknown";
  try {
    versionStr = execFileSync(codexBin, ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3000,
    }).trim();
  } catch {
    // Ignore
  }
  try {
    const out = execFileSync(codexBin, ["features", "list"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3000,
    });
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().match(/^([A-Za-z0-9_.-]+)\s+(.+?)\s+(true|false)$/);
      if (m) {
        features.set(m[1], {
          stage: m[2].trim().toLowerCase(),
          defaultEnabled: m[3] === "true",
        });
      }
    }
  } catch {
    // Future CLI might rename `features list`; handled gracefully via strict-config validation
  }
  cachedBinaryProbe = { codexBin, versionStr, features };
  return cachedBinaryProbe;
}

function buildDynamicFeaturesLines({ probe, enableSubagents, disableShellTool }) {
  const desiredFalse = new Set([
    "memories",
    "plugins",
    "apps",
    "goals",
    "hooks",
    "browser_use",
    "computer_use",
    "image_generation",
  ]);
  if (disableShellTool) desiredFalse.add("shell_tool");

  const hasFeatureCatalog = probe && probe.features && probe.features.size > 0;
  if (!hasFeatureCatalog) {
    // Minimal fallback when `features list` output format changes (validated next by `--strict-config`)
    const minimal = [
      "[features]",
      ...(disableShellTool ? ["shell_tool = false"] : []),
      ...(enableSubagents ? [] : ["multi_agent_v2 = false"]),
    ];
    return minimal.length > 1 ? minimal : [];
  }

  const lines = ["[features]"];
  const isConfigurable = (info) =>
    info && info.stage !== "removed" && info.stage !== "deprecated";

  for (const key of desiredFalse) {
    const info = probe.features.get(key);
    if (isConfigurable(info)) {
      lines.push(`${key} = false`);
    }
  }

  if (!enableSubagents) {
    // Explicitly force `multi_agent_v2 = false` AND any future `multi_agent*` / `subagent*` flags
    for (const [key, info] of probe.features.entries()) {
      if (!isConfigurable(info)) continue;
      if (
        /^(multi_agent|subagent|agent_message_board|runtime_agent_instances)/i.test(key) &&
        !lines.includes(`${key} = false`)
      ) {
        lines.push(`${key} = false`);
      }
    }
  }

  const skipSkills = probe.features.get("skip_host_skill_discovery");
  if (isConfigurable(skipSkills)) {
    lines.push("skip_host_skill_discovery = true");
  }

  return lines.length > 1 ? lines : [];
}

function validateConfigAgainstCodexBinary(codexBin, cleanCodexHome) {
  const schemaFile = path.join(cleanCodexHome, ".probe_schema.json");
  try {
    fs.writeFileSync(
      schemaFile,
      '{"type":"object","properties":{"ok":{"type":"boolean"}},"required":["ok"],"additionalProperties":false}',
      "utf8"
    );
    try {
      execFileSync(
        codexBin,
        [
          "exec",
          "--strict-config",
          "-c",
          'model_provider="__agy_cfg_probe__"',
          "--skip-git-repo-check",
          "--output-schema",
          schemaFile,
          "noop",
        ],
        {
          env: { ...process.env, CODEX_HOME: cleanCodexHome },
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 4000,
        }
      );
      return { ok: true, verified: true, unknownField: null };
    } catch (err) {
      const outMsg = `${err?.stderr || ""}\n${err?.stdout || ""}`;
      // IMPORTANT: Check the sentinel provider error FIRST! In `codex-rs/exec/src/lib.rs`,
      // `Model provider '__agy_cfg_probe__' not found` is emitted AFTER `--strict-config` TOML
      // deserialization succeeds, and may itself be prefixed with `Error loading config.toml:`.
      if (/Model provider [`']?__agy_cfg_probe__[`']? not found/i.test(outMsg)) {
        return { ok: true, verified: true, unknownField: null };
      }
      const unk = outMsg.match(/unknown configuration field [`']([A-Za-z0-9_.-]+)[`']/i);
      if (unk || /Error loading config\.toml|TOML parse error|invalid type:|unknown variant/i.test(outMsg)) {
        return {
          ok: false,
          verified: true,
          unknownField: unk ? unk[1] : null,
          rawError: outMsg.trim().slice(0, 320),
        };
      }
      if (/unexpected argument ['"]?--strict-config['"]?/i.test(outMsg)) {
        return {
          ok: false,
          verified: false,
          strictUnsupported: true,
          unknownField: null,
          rawError: outMsg.trim().slice(0, 320),
        };
      }
      const fullMsg = `${outMsg}\n${err?.message || ""}`.trim();
      return {
        ok: false,
        verified: false,
        unverified: true,
        unknownField: null,
        rawError: fullMsg.slice(0, 320) || "unknown probe failure",
      };
    }
  } finally {
    try {
      if (fs.existsSync(schemaFile)) fs.unlinkSync(schemaFile);
    } catch {
      // Ignore
    }
  }
}

function pruneTomlFieldOrSection(lines, badKey, protectedKeys = new Set()) {
  if (!badKey || protectedKeys.has(badKey)) return lines;
  const escaped = badKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sectionHeaderRe = new RegExp(`^\\s*\\[${escaped}(?:\\.[^\\]]+)?\\]\\s*$`);
  if (lines.some((ln) => sectionHeaderRe.test(ln))) {
    if (protectedKeys.has(`${badKey}.enabled`)) return lines;
    const out = [];
    let skippingSection = false;
    for (const ln of lines) {
      if (/^\s*\[[^\]]+\]\s*$/.test(ln)) {
        skippingSection = sectionHeaderRe.test(ln);
        if (!skippingSection) out.push(ln);
        continue;
      }
      if (!skippingSection) out.push(ln);
    }
    return out;
  }

  const lastDot = badKey.lastIndexOf(".");
  const targetSection = lastDot > 0 ? badKey.slice(0, lastDot) : null;
  const shortKey = lastDot > 0 ? badKey.slice(lastDot + 1) : badKey;
  const shortKeyEsc = shortKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keyLineRe = new RegExp(`^\\s*${shortKeyEsc}\\s*=`);

  const removeMatchingLine = (matchSectionPredicate) => {
    let curSec = null;
    let removed = false;
    const next = [];
    for (const ln of lines) {
      const secM = ln.trim().match(/^\[([^\]]+)\]$/);
      if (secM) {
        curSec = secM[1].trim();
        next.push(ln);
        continue;
      }
      const fullKey = curSec ? `${curSec}.${shortKey}` : shortKey;
      if (
        !removed &&
        matchSectionPredicate(curSec) &&
        !protectedKeys.has(fullKey) &&
        keyLineRe.test(ln)
      ) {
        removed = true;
        continue;
      }
      next.push(ln);
    }
    return { next, removed };
  };

  if (targetSection !== null) {
    return removeMatchingLine((sec) => sec === targetSection).next;
  }
  const topAttempt = removeMatchingLine((sec) => sec === null);
  if (topAttempt.removed) return topAttempt.next;
  return removeMatchingLine((sec) => sec === "agents" || sec === "features").next;
}

function configRetainsSingleAgentGuard(lines) {
  let curSec = null;
  for (const ln of lines) {
    const trimmed = ln.trim();
    const secM = trimmed.match(/^\[([^\]]+)\]$/);
    if (secM) {
      curSec = secM[1].trim();
      continue;
    }
    if (curSec === "agents" && /^enabled\s*=\s*false\b/.test(trimmed)) return true;
    if (curSec === "features" && /^(multi_agent|subagent)[A-Za-z0-9_.-]*\s*=\s*false\b/.test(trimmed)) {
      return true;
    }
  }
  return false;
}

function applyInheritedUserConfigGuard(rawUserToml, { serviceTier, enableSubagents }) {
  const lines = String(rawUserToml || "").split(/\r?\n/);
  const out = [];
  let curSec = null;
  let sawAgentsSection = false;
  let wroteAgentsEnabledFalse = false;

  for (const ln of lines) {
    const trimmed = ln.trim();
    const secM = trimmed.match(/^\[([^\]]+)\]$/);
    if (secM) {
      if (curSec === "agents" && !enableSubagents && !wroteAgentsEnabledFalse) {
        out.push("enabled = false");
        wroteAgentsEnabledFalse = true;
      }
      curSec = secM[1].trim();
      if (curSec === "agents") sawAgentsSection = true;
      out.push(ln);
      continue;
    }
    if (!curSec && /^service_tier\s*=/.test(trimmed) && serviceTier === "standard") {
      continue;
    }
    if (curSec === "agents" && !enableSubagents && /^enabled\s*=/.test(trimmed)) {
      out.push("enabled = false");
      wroteAgentsEnabledFalse = true;
      continue;
    }
    if (
      curSec === "features" &&
      !enableSubagents &&
      /^(multi_agent|subagent)[A-Za-z0-9_.-]*\s*=\s*true\b/.test(trimmed)
    ) {
      const k = trimmed.split("=")[0].trim();
      out.push(`${k} = false`);
      continue;
    }
    out.push(ln);
  }
  if (curSec === "agents" && !enableSubagents && !wroteAgentsEnabledFalse) {
    out.push("enabled = false");
    wroteAgentsEnabledFalse = true;
  }
  if (!sawAgentsSection && !enableSubagents) {
    out.push("", "[agents]", "enabled = false");
  }
  if (serviceTier === "flex" || serviceTier === "priority") {
    out.unshift(`service_tier = "${serviceTier}"`);
  }
  return out.join("\n") + "\n";
}

function createCleanRoomCodexEnv({
  codexBin = "codex",
  serviceTier = "standard",
  enableSubagents = false,
  disableShellTool = true,
  lightweightSubagentModel = null,
  inheritUserConfig = false,
  linkSessionHistory = true,
} = {}) {
  const baseCodexHome = getBaseCodexHome();
  const cleanCodexHome = fs.mkdtempSync(path.join(os.tmpdir(), "idea-codex-clean-home-"));
  try {
    fs.chmodSync(cleanCodexHome, 0o700);
  } catch {
    // Ignore chmod unsupported platforms
  }

  const symlinkTargets = [
    "auth.json",
    ".env",
    "models_cache.json",
    "models_cache.codex_work_desktop.json",
    "version.json",
    "installation_id",
    ...(linkSessionHistory ? ["sessions", "session_index.jsonl"] : []),
    ...(inheritUserConfig ? ["skills", "plugins", "rules", "memories"] : []),
  ];
  const createdLinks = [];

  for (const name of symlinkTargets) {
    const srcPath = path.join(baseCodexHome, name);
    const dstPath = path.join(cleanCodexHome, name);
    if (!fs.existsSync(srcPath)) continue;
    try {
      const stat = fs.statSync(srcPath);
      const linkType = stat.isDirectory() ? "junction" : "file";
      fs.symlinkSync(srcPath, dstPath, linkType);
      createdLinks.push({ name, srcPath, dstPath });
    } catch {
      if (name === "auth.json" || name === "models_cache.json") {
        try {
          fs.copyFileSync(srcPath, dstPath);
          fs.chmodSync(dstPath, 0o600);
        } catch {
          // Best-effort copy fallback
        }
      }
    }
  }

  const probe = probeCodexBinaryCapabilities(codexBin);
  const cfgPath = path.join(cleanCodexHome, "config.toml");
  const userConfigPath = path.join(baseCodexHome, "config.toml");

  let activeTierLabel = "unverified";
  let agentsGuardState = enableSubagents ? "on" : "off_unverified";
  let configRejectedError = null;

  if (inheritUserConfig) {
    const rawUserToml = fs.existsSync(userConfigPath)
      ? fs.readFileSync(userConfigPath, "utf8")
      : "";
    const guardedToml = applyInheritedUserConfigGuard(rawUserToml, {
      serviceTier,
      enableSubagents,
    });
    fs.writeFileSync(cfgPath, guardedToml, { encoding: "utf8", mode: 0o600 });
    const check = validateConfigAgainstCodexBinary(codexBin, cleanCodexHome);
    activeTierLabel = check.ok ? "inherit_guarded" : "inherit_unverified";
    agentsGuardState = enableSubagents ? "on" : check.ok ? "off" : "off_unverified";
    if (!enableSubagents && !check.ok && check.verified) {
      configRejectedError = check.rawError || "inherited config failed --strict-config";
    }
  } else {
    let providerLines = "";
    if (fs.existsSync(userConfigPath)) {
      try {
        providerLines = extractProviderConfigLines(fs.readFileSync(userConfigPath, "utf8"));
      } catch {
        providerLines = "";
      }
    }

    const featureLines = buildDynamicFeaturesLines({
      probe,
      enableSubagents,
      disableShellTool,
    });

    const tierLine =
      serviceTier === "flex" || serviceTier === "priority"
        ? [`service_tier = "${serviceTier}"`]
        : [];
    const provBlock = providerLines ? [providerLines] : [];

    const fullAgentsBlock = enableSubagents
      ? []
      : [
          "",
          "[agents]",
          "enabled = false",
          "max_concurrent_threads_per_session = 1",
          ...(lightweightSubagentModel
            ? [`default_subagent_model = "${lightweightSubagentModel}"`]
            : []),
          'default_subagent_reasoning_effort = "low"',
        ];
    const minimalAgentsBlock = enableSubagents ? [] : ["", "[agents]", "enabled = false"];

    // Note: when `!enableSubagents`, we NEVER include a bare fallback that silently drops the
    // single-agent guard (`[agents].enabled = false` or `features.multi_agent* = false`).
    const candidateConfigs = [
      {
        tierLabel: "strict_v1",
        lines: [
          'personality = "pragmatic"',
          "suppress_unstable_features_warning = true",
          ...tierLine,
          ...provBlock,
          ...fullAgentsBlock,
          ...(featureLines.length > 0 ? ["", ...featureLines] : []),
          "",
        ],
      },
      {
        tierLabel: "minimal_agents",
        lines: [
          ...tierLine,
          ...provBlock,
          ...minimalAgentsBlock,
          ...(featureLines.length > 0 ? ["", ...featureLines] : []),
          "",
        ],
      },
      {
        tierLabel: "features_guard_only",
        lines: [
          ...tierLine,
          ...provBlock,
          ...(featureLines.length > 0 ? ["", ...featureLines] : []),
          "",
        ],
      },
      ...(enableSubagents
        ? [
            {
              tierLabel: "bare_provider_opt_in",
              lines: [...provBlock, ""],
            },
          ]
        : []),
    ];

    const protectedKeys = enableSubagents ? new Set() : new Set(["agents.enabled"]);
    let accepted = false;
    let sawStrictUnsupported = false;
    let sawUnverifiedError = false;
    let lastSchemaErr = null;

    for (const cand of candidateConfigs) {
      let workingLines = [...cand.lines];
      if (!enableSubagents && !configRetainsSingleAgentGuard(workingLines)) {
        continue;
      }
      for (let attempt = 0; attempt < 6; attempt++) {
        fs.writeFileSync(cfgPath, workingLines.join("\n"), { encoding: "utf8", mode: 0o600 });
        const check = validateConfigAgainstCodexBinary(codexBin, cleanCodexHome);
        if (check.ok) {
          if (enableSubagents || configRetainsSingleAgentGuard(workingLines)) {
            accepted = true;
            activeTierLabel = cand.tierLabel;
            agentsGuardState = enableSubagents ? "on" : "off";
            break;
          }
        }
        if (check.strictUnsupported) {
          sawStrictUnsupported = true;
          break;
        }
        if (check.unverified) {
          sawUnverifiedError = true;
          lastSchemaErr = check.rawError || lastSchemaErr;
          break;
        }
        lastSchemaErr = check.rawError || lastSchemaErr;
        if (check.unknownField) {
          const filtered = pruneTomlFieldOrSection(workingLines, check.unknownField, protectedKeys);
          if (
            filtered.length < workingLines.length &&
            (enableSubagents || configRetainsSingleAgentGuard(filtered))
          ) {
            workingLines = filtered;
            continue;
          }
        }
        break;
      }
      if (accepted || sawStrictUnsupported || sawUnverifiedError) break;
    }

    if (!accepted) {
      // Never leave a stripped file on disk: write `minimal_agents` and report verification truth.
      fs.writeFileSync(cfgPath, candidateConfigs[1].lines.join("\n"), {
        encoding: "utf8",
        mode: 0o600,
      });
      if (sawStrictUnsupported) {
        activeTierLabel = "unverified_no_strict_flag";
        agentsGuardState = enableSubagents ? "on" : "off_unverified";
      } else if (sawUnverifiedError) {
        activeTierLabel = "unverified_probe_error";
        agentsGuardState = enableSubagents ? "on" : "off_unverified";
      } else {
        activeTierLabel = "rejected_by_strict_config";
        agentsGuardState = enableSubagents ? "on" : "rejected";
        if (!enableSubagents) {
          configRejectedError =
            lastSchemaErr || "all single-agent guard configs rejected by --strict-config";
        }
      }
    }
  }

  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  env.CODEX_HOME = cleanCodexHome;

  const cleanup = () => {
    try {
      const authDst = path.join(cleanCodexHome, "auth.json");
      const authSrc = path.join(baseCodexHome, "auth.json");
      if (fs.existsSync(authDst) && fs.existsSync(baseCodexHome)) {
        const lstat = fs.lstatSync(authDst);
        if (!lstat.isSymbolicLink() && lstat.isFile()) {
          const srcMtime = fs.existsSync(authSrc) ? fs.statSync(authSrc).mtimeMs : 0;
          if (lstat.mtimeMs > srcMtime) {
            fs.copyFileSync(authDst, authSrc);
            try {
              fs.chmodSync(authSrc, 0o600);
            } catch {
              // Ignore
            }
          }
        }
      }
    } catch {
      // Ignore auth sync errors
    }

    for (const { dstPath } of createdLinks) {
      try {
        if (fs.lstatSync(dstPath).isSymbolicLink()) {
          fs.unlinkSync(dstPath);
        }
      } catch {
        // Ignore already removed
      }
    }
    try {
      fs.rmSync(cleanCodexHome, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  };

  const modeKind = inheritUserConfig ? "inherit_guarded" : "clean_room";
  return {
    env,
    baseCodexHome,
    cleanCodexHome,
    codexBin,
    codexVersion: probe.versionStr,
    configProfile: activeTierLabel,
    agentsGuardState,
    configRejectedError,
    modeNote: `${modeKind} (${probe.versionStr}, cfg=${activeTierLabel}, service_tier=${serviceTier}, agents=${agentsGuardState}, shell=${
      disableShellTool && !inheritUserConfig ? "off" : "on"
    }${linkSessionHistory ? "" : ", sessions=isolated"})`,
    cleanup,
  };
}

function formatDurationZh(totalSeconds) {
  if (typeof totalSeconds !== "number" || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return "未知";
  }
  const sec = Math.max(0, Math.round(totalSeconds));
  if (sec < 60) return "不到 1 分钟";
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const parts = [];
  if (days > 0) parts.push(`${days} 天`);
  if (hours > 0) parts.push(`${hours} 小时`);
  if (mins > 0 && days < 7) parts.push(`${mins} 分钟`);
  return parts.join(" ") || "不到 1 分钟";
}

class QuotaPolicySkipError extends Error {
  constructor(message, quotaStatus, quotaSnapshot = null, quotaGuardMeta = null) {
    super(message);
    this.name = "QuotaPolicySkipError";
    this.isQuotaPolicySkip = true;
    this.quotaStatus = quotaStatus;
    this.quotaSnapshot = quotaSnapshot;
    this.quotaGuardMeta = quotaGuardMeta;
  }
}

function isLikelyUsageLimitError(err) {
  const msg = String(err?.message || err || "");
  return /usage[_\s-]?limit|rate[_\s-]?limit[_\s-]?reached|hit your usage limit|quota[_\s-]*(exceeded|exhausted|reached)|weekly[_\s-]*limit/i.test(
    msg
  );
}

function withEphemeralQuotaRpcHome(baseCodexHome, preferredCleanHome, allowReuseCleanHome, fn) {
  if (allowReuseCleanHome && preferredCleanHome && fs.existsSync(preferredCleanHome)) {
    return fn(preferredCleanHome);
  }
  const rpcHome = fs.mkdtempSync(path.join(os.tmpdir(), "codex-quota-rpc-"));
  const links = [];
  try {
    try {
      fs.chmodSync(rpcHome, 0o700);
    } catch {
      // Ignore
    }
    for (const name of ["auth.json", ".env", "version.json", "installation_id"]) {
      const src = path.join(baseCodexHome, name);
      const dst = path.join(rpcHome, name);
      if (!fs.existsSync(src)) continue;
      try {
        fs.symlinkSync(src, dst, "file");
        links.push(dst);
      } catch {
        if (name === "auth.json") {
          try {
            fs.copyFileSync(src, dst);
            fs.chmodSync(dst, 0o600);
          } catch {
            // Ignore
          }
        }
      }
    }
    let providerLines = "";
    const userCfg = path.join(baseCodexHome, "config.toml");
    if (fs.existsSync(userCfg)) {
      try {
        providerLines = extractProviderConfigLines(fs.readFileSync(userCfg, "utf8"));
      } catch {
        providerLines = "";
      }
    }
    const cfgBody = [
      ...(providerLines ? [providerLines, ""] : []),
      "[features]",
      "plugins = false",
      "memories = false",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(rpcHome, "config.toml"), cfgBody, { encoding: "utf8", mode: 0o600 });
    return fn(rpcHome);
  } finally {
    // Note: if `fn` returns a Promise, cleanup runs after Promise settles below
  }
}

async function callCodexAppServerMethod({
  codexBin,
  baseCodexHome,
  cleanCodexHome = null,
  reuseCleanHome = true,
  method,
  params = {},
  timeoutMs = 15000,
}) {
  let tempRpcHome = null;
  const tempLinks = [];
  let targetHome = cleanCodexHome;

  if (!reuseCleanHome || !targetHome || !fs.existsSync(targetHome)) {
    tempRpcHome = fs.mkdtempSync(path.join(os.tmpdir(), "codex-quota-rpc-"));
    try {
      fs.chmodSync(tempRpcHome, 0o700);
    } catch {
      // Ignore
    }
    for (const name of ["auth.json", ".env", "version.json", "installation_id"]) {
      const src = path.join(baseCodexHome, name);
      const dst = path.join(tempRpcHome, name);
      if (!fs.existsSync(src)) continue;
      try {
        fs.symlinkSync(src, dst, "file");
        tempLinks.push(dst);
      } catch {
        if (name === "auth.json") {
          try {
            fs.copyFileSync(src, dst);
            fs.chmodSync(dst, 0o600);
          } catch {
            // Ignore
          }
        }
      }
    }
    let providerLines = "";
    const userCfg = path.join(baseCodexHome, "config.toml");
    if (fs.existsSync(userCfg)) {
      try {
        providerLines = extractProviderConfigLines(fs.readFileSync(userCfg, "utf8"));
      } catch {
        providerLines = "";
      }
    }
    const cfgBody = [
      ...(providerLines ? [providerLines, ""] : []),
      "[features]",
      "plugins = false",
      "memories = false",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(tempRpcHome, "config.toml"), cfgBody, {
      encoding: "utf8",
      mode: 0o600,
    });
    targetHome = tempRpcHome;
  }

  const cleanupTemp = () => {
    if (!tempRpcHome) return;
    try {
      const authDst = path.join(tempRpcHome, "auth.json");
      const authSrc = path.join(baseCodexHome, "auth.json");
      if (fs.existsSync(authDst) && fs.existsSync(baseCodexHome)) {
        const lstat = fs.lstatSync(authDst);
        if (!lstat.isSymbolicLink() && lstat.isFile()) {
          const srcMtime = fs.existsSync(authSrc) ? fs.statSync(authSrc).mtimeMs : 0;
          if (lstat.mtimeMs > srcMtime) {
            fs.copyFileSync(authDst, authSrc);
            try {
              fs.chmodSync(authSrc, 0o600);
            } catch {
              // Ignore
            }
          }
        }
      }
    } catch {
      // Ignore
    }
    for (const dst of tempLinks) {
      try {
        if (fs.lstatSync(dst).isSymbolicLink()) fs.unlinkSync(dst);
      } catch {
        // Ignore
      }
    }
    try {
      fs.rmSync(tempRpcHome, { recursive: true, force: true });
    } catch {
      // Ignore
    }
    tempRpcHome = null;
  };

  try {
    return await new Promise((resolve) => {
      let settled = false;
      let child = null;
      let buf = "";
      let timer = null;
      let killTimer = null;

      const finish = (res) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (killTimer) clearTimeout(killTimer);
        resolve(res);
      };

      const terminateChild = () => {
        if (!child || child.killed || child.exitCode !== null) return;
        try {
          child.stdin?.end();
        } catch {
          // Ignore
        }
        try {
          child.kill("SIGTERM");
        } catch {
          // Ignore
        }
        killTimer = setTimeout(() => {
          if (child && child.exitCode === null) {
            try {
              child.kill("SIGKILL");
            } catch {
              // Ignore
            }
          }
        }, 250);
        if (typeof killTimer.unref === "function") killTimer.unref();
      };

      try {
        child = spawn(codexBin, ["app-server", "--listen", "stdio://"], {
          env: { ...process.env, CODEX_HOME: targetHome },
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (err) {
        finish({ ok: false, result: null, error: err?.message || String(err) });
        return;
      }

      const safeSend = (payload) => {
        try {
          if (child?.stdin && !child.stdin.destroyed && child.stdin.writable) {
            child.stdin.write(JSON.stringify(payload) + "\n");
          }
        } catch {
          // Ignore EPIPE
        }
      };

      child.stdin?.on("error", () => {});
      child.stderr?.on("data", () => {});

      timer = setTimeout(() => {
        terminateChild();
        finish({ ok: false, result: null, error: `app-server ${method} timeout (${timeoutMs}ms)` });
      }, timeoutMs);
      if (typeof timer.unref === "function") timer.unref();

      const handleLine = (line) => {
        if (!line || settled) return;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!msg || typeof msg !== "object") return;
        if (msg.id === 1) {
          if (msg.error) {
            terminateChild();
            finish({
              ok: false,
              result: null,
              error: msg.error.message || JSON.stringify(msg.error),
            });
            return;
          }
          safeSend({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });
          safeSend({ jsonrpc: "2.0", id: 2, method, params });
        } else if (msg.id === 2) {
          terminateChild();
          if (msg.error) {
            finish({
              ok: false,
              result: null,
              error: msg.error.message || JSON.stringify(msg.error),
            });
          } else {
            finish({ ok: true, result: msg.result ?? null, error: null });
          }
        }
      };

      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk) => {
        buf += chunk;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? "";
        for (const raw of lines) {
          handleLine(raw.trim());
        }
      });

      child.once("error", (err) => {
        finish({ ok: false, result: null, error: err?.message || String(err) });
      });

      child.once("close", () => {
        const rem = buf.trim();
        if (rem && !settled) handleLine(rem);
        if (!settled) {
          finish({ ok: false, result: null, error: `app-server exited before responding to ${method}` });
        }
      });

      safeSend({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          clientInfo: { name: "idea-landscape-quota-guard", version: "1.0.0" },
          capabilities: { experimentalApi: true },
        },
      });
    });
  } finally {
    cleanupTemp();
  }
}

function normalizeRateLimitWindow(win) {
  if (!win || typeof win !== "object") return null;
  const usedPercent =
    typeof win.usedPercent === "number"
      ? win.usedPercent
      : typeof win.used_percent === "number"
        ? win.used_percent
        : null;
  const windowMins = win.windowDurationMins ?? win.window_minutes ?? null;
  const rawResets = win.resetsAt ?? win.resets_at ?? null;
  const resetsAtSec =
    typeof rawResets === "number" && Number.isFinite(rawResets) && rawResets > 0
      ? rawResets > 1e12
        ? Math.round(rawResets / 1000)
        : Math.round(rawResets)
      : null;
  if (usedPercent === null && windowMins === null && resetsAtSec === null) return null;
  return {
    usedPercent,
    windowMins: typeof windowMins === "number" ? windowMins : null,
    resetsAtSec,
  };
}

function parseWeeklyQuotaSnapshot(rpcResult, nowSec = Math.floor(Date.now() / 1000)) {
  if (!rpcResult || typeof rpcResult !== "object") return null;
  const bucket =
    rpcResult?.rateLimitsByLimitId?.codex ||
    rpcResult?.rate_limits_by_limit_id?.codex ||
    rpcResult?.rateLimits ||
    rpcResult?.rate_limits ||
    null;

  const primaryWin = normalizeRateLimitWindow(bucket?.primary);
  const secondaryWin = normalizeRateLimitWindow(bucket?.secondary);

  // Strictly identify the 7-day WEEKLY window (`secondary` = 10080 mins), NEVER mistaking the
  // 5-hour rolling window (`primary` = 300 mins) for weekly quota!
  let weeklyWin = null;
  if (
    secondaryWin &&
    (secondaryWin.windowMins === null || secondaryWin.windowMins >= WEEKLY_WINDOW_MIN_DURATION_MINS)
  ) {
    weeklyWin = secondaryWin;
  } else if (
    primaryWin &&
    primaryWin.windowMins !== null &&
    primaryWin.windowMins >= WEEKLY_WINDOW_MIN_DURATION_MINS
  ) {
    weeklyWin = primaryWin;
  }
  const shortWin = primaryWin && primaryWin !== weeklyWin ? primaryWin : null;

  const ordinaryAllowed =
    rpcResult?.ordinaryUsageAllowed ?? rpcResult?.ordinary_usage_allowed ?? null;
  const creditsSnap = bucket?.credits || null;
  const hasPaidOverflow = Boolean(
    creditsSnap?.unlimited === true ||
      ((creditsSnap?.hasCredits ?? creditsSnap?.has_credits) === true &&
        Number(creditsSnap?.balance || 0) > 0)
  );

  const isWeeklyExhausted = Boolean(
    weeklyWin &&
      weeklyWin.usedPercent !== null &&
      ((weeklyWin.usedPercent >= 100 && (!hasPaidOverflow || ordinaryAllowed === false)) ||
        (ordinaryAllowed === false &&
          weeklyWin.usedPercent >= 99 &&
          (!shortWin || (shortWin.usedPercent ?? 0) < 100)))
  );

  const isShortWindowBlockingOnly = Boolean(
    !isWeeklyExhausted &&
      ordinaryAllowed === false &&
      !hasPaidOverflow &&
      shortWin &&
      (shortWin.usedPercent ?? 0) >= 100
  );

  const weeklyRemainingSec =
    weeklyWin?.resetsAtSec !== null && weeklyWin?.resetsAtSec !== undefined
      ? Math.max(0, weeklyWin.resetsAtSec - nowSec)
      : null;
  const shortRemainingSec =
    shortWin?.resetsAtSec !== null && shortWin?.resetsAtSec !== undefined
      ? Math.max(0, shortWin.resetsAtSec - nowSec)
      : null;

  const resetSummary =
    rpcResult?.rateLimitResetCredits ?? rpcResult?.rate_limit_reset_credits ?? null;
  const rawAvail = Number(resetSummary?.availableCount ?? resetSummary?.available_count ?? 0);
  const rawCredits = Array.isArray(resetSummary?.credits) ? resetSummary.credits : null;

  const usableCredits = (rawCredits || [])
    .filter((c) => {
      if (!c || typeof c !== "object") return false;
      const st = String(c.status || "available").toLowerCase();
      if (st !== "available") return false;
      const rType = String(c.resetType ?? c.reset_type ?? "codexRateLimits");
      if (rType && rType !== "codexRateLimits" && rType !== "unknown") return false;
      const exp = c.expiresAt ?? c.expires_at ?? null;
      if (typeof exp === "number" && exp > 0) {
        const expSec = exp > 1e12 ? Math.round(exp / 1000) : Math.round(exp);
        if (expSec <= nowSec) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aCodex = (a.resetType ?? a.reset_type) === "codexRateLimits" ? 0 : 1;
      const bCodex = (b.resetType ?? b.reset_type) === "codexRateLimits" ? 0 : 1;
      if (aCodex !== bCodex) return aCodex - bCodex;
      const aExp = Number(a.expiresAt ?? a.expires_at ?? Number.POSITIVE_INFINITY);
      const bExp = Number(b.expiresAt ?? b.expires_at ?? Number.POSITIVE_INFINITY);
      return aExp - bExp;
    });

  let availableResetCount = 0;
  if (rawCredits !== null) {
    if (Number.isFinite(rawAvail) && rawAvail > rawCredits.length) {
      availableResetCount = Math.max(usableCredits.length, Math.floor(rawAvail));
    } else if (rawCredits.length > 0) {
      availableResetCount = usableCredits.length;
    } else {
      availableResetCount = 0;
    }
  } else {
    availableResetCount = Number.isFinite(rawAvail) && rawAvail > 0 ? Math.floor(rawAvail) : 0;
  }

  return {
    planType: bucket?.planType ?? bucket?.plan_type ?? null,
    ordinaryAllowed,
    hasPaidOverflow,
    weeklyWin,
    shortWin,
    isWeeklyExhausted,
    isShortWindowBlockingOnly,
    weeklyRemainingSec,
    weeklyRemainingHuman: formatDurationZh(weeklyRemainingSec),
    shortRemainingSec,
    shortRemainingHuman: formatDurationZh(shortRemainingSec),
    availableResetCount,
    selectedCreditId: usableCredits[0]?.id || null,
    selectedCreditTitle: usableCredits[0]?.title || null,
  };
}

function evaluateWeeklyQuotaDecision(
  snapshot,
  { allowAutoReset = true, alreadyConsumedReset = false } = {}
) {
  if (!snapshot) {
    return {
      decision: "proceed",
      reason: "未检测到受限的配额窗口，正常放行",
    };
  }
  if (!snapshot.weeklyWin) {
    if (snapshot.isShortWindowBlockingOnly) {
      return {
        decision: "skip_5h_cooldown",
        reason: `当前 Codex 5 小时短窗口额度已用满（当前套餐无 7 天周限额桶），距 5 小时窗口自动恢复还需 ${snapshot.shortRemainingHuman}，本次暂停调用 Codex。`,
      };
    }
    return {
      decision: "proceed",
      reason: "当前套餐无受限的 7 天周额度窗口，5 小时短窗口正常放行",
    };
  }
  const wPct = snapshot.weeklyWin.usedPercent ?? 0;
  if (!snapshot.isWeeklyExhausted) {
    if (snapshot.isShortWindowBlockingOnly) {
      return {
        decision: "skip_5h_cooldown",
        reason: `当前仅 Codex 5 小时短窗口额度已用满（周额度已用 ${wPct}%，尚未耗尽，按规则不动用周额度重置次数），距 5 小时窗口恢复还需 ${snapshot.shortRemainingHuman}，本次不使用 Codex。`,
      };
    }
    return {
      decision: "proceed",
      reason: `周额度已用 ${wPct}%（距自动恢复 ${snapshot.weeklyRemainingHuman}），可用重置 ${snapshot.availableResetCount} 次，正常放行`,
    };
  }

  // Weekly quota IS exhausted (`isWeeklyExhausted === true`)
  if (
    snapshot.weeklyRemainingSec === null ||
    snapshot.weeklyRemainingSec <= WEEKLY_RESET_MIN_REMAINING_SEC
  ) {
    return {
      decision: "skip_weekly_wait_short",
      reason: `Codex 周额度已用完（${wPct}%），距离自动恢复剩余 ${snapshot.weeklyRemainingHuman}（未超过 2 天 12 小时阈值，按规则保留重置次数不动用），本次不使用 Codex。`,
    };
  }

  // Weekly quota IS exhausted AND remaining recovery time > 2 days 12 hours (> 216,000s)
  if (!allowAutoReset) {
    return {
      decision: "skip_auto_reset_disabled",
      reason: `Codex 周额度已用完（${wPct}%，距自动恢复还需 ${snapshot.weeklyRemainingHuman}，大于 2 天 12 小时），但当前传参禁用了自动重置（--no-auto-reset），本次不使用 Codex。`,
    };
  }
  if (alreadyConsumedReset) {
    return {
      decision: "skip_reset_already_used_once",
      reason: `Codex 周额度已用完（${wPct}%），且本次任务已自动使用过 1 次重置保护上限，停止继续调用 Codex。`,
    };
  }
  if (snapshot.availableResetCount <= 0) {
    return {
      decision: "skip_weekly_no_reset",
      reason: `Codex 周额度已用完（${wPct}%，距离自动恢复还需 ${snapshot.weeklyRemainingHuman}，大于 2 天 12 小时），但当前没有可用重置次数（剩余 0 次），本次不使用 Codex。`,
    };
  }

  return {
    decision: "consume_reset",
    creditId: snapshot.selectedCreditId,
    creditTitle: snapshot.selectedCreditTitle,
    reason: `Codex 周额度已用完（${wPct}%），且距离自动恢复还需 ${snapshot.weeklyRemainingHuman}（大于 2 天 12 小时），检测到可用重置 ${snapshot.availableResetCount} 次，自动使用 1 次重置`,
  };
}

async function ensureCodexWeeklyQuotaReady({
  codexBin,
  baseCodexHome,
  cleanCodexHome = null,
  reuseCleanHome = true,
  allowAutoReset = true,
  quotaTracker,
  phaseLabel = "preflight",
}) {
  const authMode = detectCodexAuthMode(baseCodexHome);
  if (authMode === "api_key") {
    return { allowRun: true, status: "proceed_api_key", snapshot: null, resetUsed: false };
  }

  const readRes = await callCodexAppServerMethod({
    codexBin,
    baseCodexHome,
    cleanCodexHome,
    reuseCleanHome,
    method: "account/rateLimits/read",
    params: {},
  });

  if (!readRes.ok || !readRes.result) {
    process.stderr.write(
      `[quota-guard:${phaseLabel}] 未能读取周额度状态（${readRes.error || "empty"}），按默认流程继续。\n`
    );
    return {
      allowRun: true,
      status: "proceed_probe_unavailable",
      snapshot: null,
      resetUsed: false,
      probeError: readRes.error || "empty",
    };
  }

  const snapshot = parseWeeklyQuotaSnapshot(readRes.result);
  if (quotaTracker) quotaTracker.lastSnapshot = snapshot;

  const evalRes = evaluateWeeklyQuotaDecision(snapshot, {
    allowAutoReset,
    alreadyConsumedReset: (quotaTracker?.consumedCount ?? 0) >= 1,
  });

  if (evalRes.decision === "proceed") {
    if (snapshot?.weeklyWin) {
      const sPct = snapshot.shortWin?.usedPercent ?? 0;
      process.stderr.write(
        `[quota-guard:${phaseLabel}] 周额度已用 ${snapshot.weeklyWin.usedPercent}%（距恢复 ${snapshot.weeklyRemainingHuman}）· 5h窗口已用 ${sPct}% · 可用重置 ${snapshot.availableResetCount} 次 -> 放行\n`
      );
    }
    return { allowRun: true, status: "proceed", snapshot, resetUsed: false };
  }

  if (evalRes.decision !== "consume_reset") {
    process.stderr.write(`[quota-guard:${phaseLabel}] ⏭️ ${evalRes.reason}\n`);
    return {
      allowRun: false,
      status: evalRes.decision,
      reason: evalRes.reason,
      snapshot,
      resetUsed: false,
    };
  }

  // `consume_reset`: Weekly quota exhausted AND remaining > 2d 12h AND reset credit available!
  process.stderr.write(`[quota-guard:${phaseLabel}] 🔄 ${evalRes.reason}...\n`);
  const attemptConsume = async (creditId) => {
    const idempotencyKey = crypto.randomUUID();
    return callCodexAppServerMethod({
      codexBin,
      baseCodexHome,
      cleanCodexHome,
      reuseCleanHome,
      method: "account/rateLimitResetCredit/consume",
      params: {
        idempotencyKey,
        ...(creditId ? { creditId } : {}),
      },
      timeoutMs: 20000,
    });
  };

  let consumeRes = await attemptConsume(evalRes.creditId);
  let outcome = consumeRes.result?.outcome || null;

  // If a specific creditId was stale (`alreadyRedeemed`) while more credits exist, retry once letting backend pick
  if (
    consumeRes.ok &&
    outcome === "alreadyRedeemed" &&
    evalRes.creditId &&
    snapshot.availableResetCount > 1
  ) {
    consumeRes = await attemptConsume(null);
    outcome = consumeRes.result?.outcome || null;
  }

  if (!consumeRes.ok || (outcome !== "reset" && outcome !== "nothingToReset")) {
    const failDetail = !consumeRes.ok
      ? `重置接口调用失败: ${consumeRes.error}`
      : `重置返回状态: ${outcome || "unknown"}`;
    const skipReason = `Codex 周额度已用完（距离自动恢复还需 ${snapshot.weeklyRemainingHuman}，大于 2 天 12 小时），但未能完成重置（${failDetail}），本次不使用 Codex。`;
    process.stderr.write(`[quota-guard:${phaseLabel}] ⏭️ ${skipReason}\n`);
    return {
      allowRun: false,
      status: "skip_weekly_no_reset",
      reason: skipReason,
      snapshot,
      resetUsed: false,
    };
  }

  if (outcome === "reset" && quotaTracker) {
    quotaTracker.consumedCount += 1;
  }

  // Verify fresh quota state after reset
  let postSnapshot = null;
  const postRead = await callCodexAppServerMethod({
    codexBin,
    baseCodexHome,
    cleanCodexHome,
    reuseCleanHome,
    method: "account/rateLimits/read",
    params: {},
  });
  if (postRead.ok && postRead.result) {
    postSnapshot = parseWeeklyQuotaSnapshot(postRead.result);
    if (quotaTracker) quotaTracker.lastSnapshot = postSnapshot;
  }

  if (
    outcome === "nothingToReset" &&
    postSnapshot &&
    (postSnapshot.isWeeklyExhausted || postSnapshot.isShortWindowBlockingOnly)
  ) {
    const skipReason = `Codex 周额度仍处于受限状态且返回 nothingToReset，本次不使用 Codex。`;
    return {
      allowRun: false,
      status: "skip_weekly_no_reset",
      reason: skipReason,
      snapshot: postSnapshot,
      resetUsed: false,
    };
  }

  const postAvail =
    postSnapshot?.availableResetCount ?? Math.max(0, snapshot.availableResetCount - (outcome === "reset" ? 1 : 0));
  const resetEvent = {
    phase: phaseLabel,
    timestamp: new Date().toISOString(),
    outcome,
    creditTitle: evalRes.creditTitle || "Full reset (Weekly + 5 hr)",
    preWeeklyUsedPct: snapshot.weeklyWin?.usedPercent ?? 100,
    preWeeklyRemainingSec: snapshot.weeklyRemainingSec,
    preWeeklyRemainingHuman: snapshot.weeklyRemainingHuman,
    postWeeklyUsedPct: postSnapshot?.weeklyWin?.usedPercent ?? 0,
    remainingResetCredits: postAvail,
  };
  if (quotaTracker) {
    quotaTracker.events.push(resetEvent);
  }

  process.stderr.write(
    `[quota-guard:${phaseLabel}] ✅ 已自动核销 1 次重置额度（重置前周额度距恢复还有 ${snapshot.weeklyRemainingHuman} > 2 天 12 小时；当前周额度已恢复为 ${
      postSnapshot?.weeklyWin?.usedPercent ?? 0
    }%，剩余可用重置 ${postAvail} 次），继续执行 Codex！\n`
  );

  return {
    allowRun: true,
    status: "reset_and_proceed",
    snapshot: postSnapshot || snapshot,
    resetUsed: outcome === "reset",
    resetEvent,
  };
}

function collectRecentRolloutFiles(codexHomes, minMtimeMs) {
  const homes = Array.isArray(codexHomes) ? codexHomes.filter(Boolean) : [codexHomes].filter(Boolean);
  const candidates = [];
  const seenRealPaths = new Set();
  const now = new Date();
  const dateOffsets = [0, -1, 1];
  const visitedDirs = new Set();

  for (const homeDir of homes) {
    const sessionsRoot = path.join(homeDir, "sessions");
    if (!fs.existsSync(sessionsRoot)) continue;
    for (const offsetDays of dateOffsets) {
      const d = new Date(now.getTime() + offsetDays * 86400000);
      for (const [y, m, day] of [
        [
          String(d.getFullYear()),
          String(d.getMonth() + 1).padStart(2, "0"),
          String(d.getDate()).padStart(2, "0"),
        ],
        [
          String(d.getUTCFullYear()),
          String(d.getUTCMonth() + 1).padStart(2, "0"),
          String(d.getUTCDate()).padStart(2, "0"),
        ],
      ]) {
        const dir = path.join(sessionsRoot, y, m, day);
        if (visitedDirs.has(dir) || !fs.existsSync(dir)) continue;
        visitedDirs.add(dir);
        try {
          for (const name of fs.readdirSync(dir)) {
            if (!name.endsWith(".jsonl")) continue;
            const fp = path.join(dir, name);
            try {
              const st = fs.statSync(fp);
              if (st.mtimeMs >= minMtimeMs - 5000) {
                let realFp = fp;
                try {
                  realFp = fs.realpathSync(fp);
                } catch {
                  // Keep original path
                }
                if (!seenRealPaths.has(realFp)) {
                  seenRealPaths.add(realFp);
                  candidates.push(realFp);
                }
              }
            } catch {
              // Ignore transient file errors
            }
          }
        } catch {
          // Ignore unreadable date dir
        }
      }
    }
  }
  return candidates;
}

function inspectStepRolloutLedger(codexHomes, rootThreadId, stepStartedAtMs) {
  if (!codexHomes || !rootThreadId) return null;
  const files = collectRecentRolloutFiles(codexHomes, stepStartedAtMs);
  if (files.length === 0) return null;

  // Pass 1: parse headers of all candidate rollout files and deduplicate by canonical thread ID
  const parsedFiles = new Map();
  for (const fp of files) {
    let raw;
    try {
      raw = fs.readFileSync(fp, "utf8");
    } catch {
      continue;
    }
    const lines = raw.split(/\r?\n/);
    let threadId = null;
    const parentRefs = new Set();
    const baseMatch = path.basename(fp).match(/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i);
    if (baseMatch) threadId = baseMatch[1];

    for (let i = 0; i < Math.min(lines.length, 6); i++) {
      if (!lines[i]) continue;
      try {
        const obj = JSON.parse(lines[i]);
        if (obj?.type === "session_meta") {
          const p = obj.payload || {};
          if (p.id) threadId = String(p.id);
          if (p.session_id) parentRefs.add(String(p.session_id));
          if (p.parent_thread_id) parentRefs.add(String(p.parent_thread_id));
          const spawnParent = p?.source?.subagent?.thread_spawn?.parent_thread_id;
          if (spawnParent) parentRefs.add(String(spawnParent));
        }
      } catch {
        // Ignore malformed header line
      }
    }
    const dedupId = threadId || fp;
    if (!parsedFiles.has(dedupId)) {
      parsedFiles.set(dedupId, { fp, lines, threadId: dedupId, parentRefs });
    }
  }

  // Transitive closure from `rootThreadId` so multi-level grandchild subagents are never missed
  const belongingIds = new Set([rootThreadId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const [tid, info] of parsedFiles.entries()) {
      if (belongingIds.has(tid)) continue;
      if (
        info.fp.includes(rootThreadId) ||
        [...info.parentRefs].some((ref) => belongingIds.has(ref))
      ) {
        belongingIds.add(tid);
        expanded = true;
      }
    }
  }

  let threadCount = 0;
  let apiCallCount = 0;
  let totalInputTokens = 0;
  let totalCachedInputTokens = 0;
  let totalOutputTokens = 0;
  let totalReasoningTokens = 0;
  let planType = null;
  const buckets = new Map();

  for (const [tid, info] of parsedFiles.entries()) {
    if (!belongingIds.has(tid)) continue;
    threadCount++;

    // Track cumulative usage BEFORE `stepStartedAtMs` so `--resume` only counts this step's delta!
    let baselineUsage = null;
    let stepLastUsage = null;

    for (const line of info.lines) {
      if (!line || !line.includes('"token_count"')) continue;
      try {
        const obj = JSON.parse(line);
        if (obj?.type !== "event_msg" || obj?.payload?.type !== "token_count") continue;
        const lineTs = obj.timestamp ? Date.parse(obj.timestamp) : stepStartedAtMs;
        const tot = obj.payload?.info?.total_token_usage;

        if (Number.isFinite(lineTs) && lineTs < stepStartedAtMs - 1000) {
          if (tot && typeof tot.input_tokens === "number") {
            baselineUsage = tot;
          }
          continue;
        }

        if (tot && typeof tot.input_tokens === "number") {
          stepLastUsage = tot;
        }
        const rl = obj.payload?.rate_limits;
        if (rl && rl.limit_id !== "premium") {
          apiCallCount++;
          if (rl.plan_type) planType = rl.plan_type;
          if (typeof rl.primary?.used_percent === "number") {
            const bucketKey = `${rl.limit_id || "default"}:${rl.primary?.window_minutes || 0}`;
            if (!buckets.has(bucketKey)) {
              buckets.set(bucketKey, {
                limitId: rl.limit_id || "default",
                windowMinutes: rl.primary?.window_minutes || null,
                samples: [],
              });
            }
            buckets.get(bucketKey).samples.push({
              ts: Number.isFinite(lineTs) ? lineTs : stepStartedAtMs,
              pri: rl.primary.used_percent,
              sec: typeof rl.secondary?.used_percent === "number" ? rl.secondary.used_percent : null,
              resetsAt: rl.primary?.resets_at || null,
            });
          }
        }
      } catch {
        // Ignore partial line
      }
    }

    if (stepLastUsage) {
      const baseIn = baselineUsage?.input_tokens || 0;
      const baseCached = baselineUsage?.cached_input_tokens || 0;
      const baseOut = baselineUsage?.output_tokens || 0;
      const baseReas = baselineUsage?.reasoning_output_tokens || 0;
      totalInputTokens += Math.max(0, (stepLastUsage.input_tokens || 0) - baseIn);
      totalCachedInputTokens += Math.max(0, (stepLastUsage.cached_input_tokens || 0) - baseCached);
      totalOutputTokens += Math.max(0, (stepLastUsage.output_tokens || 0) - baseOut);
      totalReasoningTokens += Math.max(0, (stepLastUsage.reasoning_output_tokens || 0) - baseReas);
    }
  }

  if (threadCount === 0) return null;

  // Pick the primary quota bucket with the most observations in this step
  let chosenBucket = null;
  for (const b of buckets.values()) {
    if (!chosenBucket || b.samples.length > chosenBucket.samples.length) {
      chosenBucket = b;
    }
  }

  let primaryStartPct = null;
  let primaryEndPct = null;
  let secondaryStartPct = null;
  let secondaryEndPct = null;
  let firstResetsAt = null;
  let lastResetsAt = null;
  let windowResetMidStep = false;
  const windowSegments = [];

  if (chosenBucket && chosenBucket.samples.length > 0) {
    const rlSamples = chosenBucket.samples.sort((a, b) => a.ts - b.ts);
    primaryStartPct = rlSamples[0].pri;
    primaryEndPct = rlSamples[rlSamples.length - 1].pri;
    secondaryStartPct = rlSamples[0].sec;
    secondaryEndPct = rlSamples[rlSamples.length - 1].sec;
    firstResetsAt = rlSamples[0].resetsAt;
    lastResetsAt = rlSamples[rlSamples.length - 1].resetsAt;

    let curSeg = {
      startPct: rlSamples[0].pri,
      endPct: rlSamples[0].pri,
      resetsAt: rlSamples[0].resetsAt,
    };
    for (let i = 1; i < rlSamples.length; i++) {
      const prev = rlSamples[i - 1];
      const cur = rlSamples[i];
      const didReset =
        (cur.resetsAt && prev.resetsAt && cur.resetsAt - prev.resetsAt > 600) ||
        cur.pri < prev.pri - 10;
      if (didReset) {
        windowResetMidStep = true;
        windowSegments.push(curSeg);
        curSeg = { startPct: cur.pri, endPct: cur.pri, resetsAt: cur.resetsAt };
      } else {
        curSeg.endPct = cur.pri;
        if (cur.resetsAt) curSeg.resetsAt = cur.resetsAt;
      }
    }
    windowSegments.push(curSeg);
  }

  // Honest delta: only computed within a single uninterrupted quota window (never assumes old window hit 100%!)
  const primaryDeltaPct =
    primaryStartPct !== null && primaryEndPct !== null && !windowResetMidStep
      ? Number(Math.max(0, primaryEndPct - primaryStartPct).toFixed(1))
      : null;

  return {
    threadCount,
    subagentCount: Math.max(0, threadCount - 1),
    apiCallCount,
    totalInputTokens,
    totalCachedInputTokens,
    totalUncachedInputTokens: Math.max(0, totalInputTokens - totalCachedInputTokens),
    totalOutputTokens,
    totalReasoningTokens,
    planType,
    limitId: chosenBucket?.limitId || null,
    windowMinutes: chosenBucket?.windowMinutes || null,
    firstResetsAt,
    lastResetsAt,
    windowResetMidStep,
    windowSegments,
    primaryStartPct,
    primaryEndPct,
    primaryDeltaPct,
    secondaryStartPct,
    secondaryEndPct,
  };
}

function normalizeUrlForMatch(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  return rawUrl
    .trim()
    .replace(/[),.;'"`>\]}]+$/, "")
    .replace(/#.*$/, "")
    .replace(/\.md$/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

function extractUrlsFromText(text) {
  const urls = new Set();
  if (!text) return urls;
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const norm = normalizeUrlForMatch(m[0]);
    if (norm) urls.add(norm);
  }
  return urls;
}

function defaultCleanFetchCacheDir() {
  const uidTag =
    typeof process.getuid === "function"
      ? String(process.getuid())
      : String(os.userInfo().username || "user").replace(/[^A-Za-z0-9_.-]/g, "_");
  return path.join(os.tmpdir(), `agy-clean-fetch-${uidTag}`);
}

const EVIDENCE_SIGNAL_RE =
  /(\$|\bUSD\b|¥|元\/|\/千次|\/1k|pricing|price|free|credit|quota|limit|rate|token|enterprise|pro\b|business|plan|tier|deprecated|sunset|archive|v\d+\.\d+|202[4-7][-/年]\d{1,2}|免费|定价|价格|积分|额度|上限|限频|企业版|付费|开源|下线|停更)/i;

function selectHighSignalExcerpt(text, maxChars = 2000) {
  const clean = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;

  const lines = clean.split("\n");
  const headBudget = Math.min(700, Math.floor(maxChars * 0.35));
  const head = clean.slice(0, headBudget).trim();

  const pickedWindows = [];
  let used = head.length;
  let i = 0;
  while (i < lines.length && used < maxChars - 120) {
    if (EVIDENCE_SIGNAL_RE.test(lines[i])) {
      const lo = Math.max(0, i - 2);
      const hi = Math.min(lines.length - 1, i + 4);
      const snippet = lines.slice(lo, hi + 1).join("\n").trim();
      if (snippet && !head.includes(snippet.slice(0, Math.min(80, snippet.length)))) {
        const clipped = snippet.slice(0, Math.max(160, maxChars - used - 40));
        pickedWindows.push(`(L${lo + 1}-L${hi + 1}) ${clipped}`);
        used += clipped.length + 20;
      }
      i = hi + 1;
    } else {
      i++;
    }
  }

  if (pickedWindows.length === 0) {
    return `${clean.slice(0, maxChars)}\n...[原文共 ${clean.length} 字符，此处已截断]`;
  }
  return `${head}\n...\n${pickedWindows.join("\n...\n")}\n...[原文共 ${clean.length} 字符，以上为头部与价格/限制/时间命中段]`;
}

function formatGhScoutEvidence(obj, sourceLabel) {
  const rawAudited = Array.isArray(obj.audited_candidates)
    ? obj.audited_candidates
    : Array.isArray(obj.results)
      ? obj.results
      : Array.isArray(obj.audited_repos)
        ? obj.audited_repos
        : [];
  const audited = rawAudited.filter((r) => r && r.audit_ok);
  const light = Array.isArray(obj.unaudited_candidates) ? obj.unaudited_candidates : [];
  if (audited.length === 0 && light.length === 0) return "";

  const rows = [
    `#### GitHub 官方 API 体检快照（来源：${sourceLabel}，共深审 ${audited.length} 个仓库）`,
    "| 仓库 | Stars | 协议 | 归档状态 | 创建日期 | 最近提交 | 最新 Release |",
    "| :--- | :---: | :---: | :---: | :---: | :---: | :--- |",
  ];
  for (const r of audited.slice(0, 35)) {
    rows.push(
      `| ${r.repo} | ${r.stars ?? "-"} | ${r.license || "-"} | ${
        r.archived ? "已归档(archived)" : "正常"
      } | ${r.created_at || "-"} | ${r.pushed_at || "-"} | ${r.latest_release || "-"} |`
    );
  }
  if (light.length > 0) {
    const sample = light
      .slice(0, 12)
      .map((c) => `${c.repo}(${c.stars ?? 0}★, push:${c.pushed_at || "?"}${c.archived ? ", 已归档" : ""})`)
      .join("；");
    rows.push(`- 其余浅层召回候选摘要（前 ${Math.min(12, light.length)}/${light.length}）：${sample}`);
  }
  return rows.join("\n");
}

const NON_REPO_GITHUB_OWNERS = new Set([
  "topics",
  "trending",
  "search",
  "features",
  "pricing",
  "enterprise",
  "orgs",
  "organizations",
  "users",
  "settings",
  "marketplace",
  "apps",
  "sponsors",
  "about",
  "blog",
  "changelog",
  "login",
  "join",
  "explore",
  "collections",
  "events",
  "notifications",
  "pulls",
  "issues",
  "gist",
]);

function extractGitHubTargetsFromText(text) {
  const repos = [];
  const seenRepos = new Set();
  const files = [];
  const seenFiles = new Set();
  if (!text) return { repos, files };

  const repoUrlRe = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/([^\s<>"')\]]*))?/gi;
  let m;
  while ((m = repoUrlRe.exec(text)) !== null) {
    const owner = m[1];
    const repo = m[2].replace(/\.git$/i, "").replace(/[),.;'"`>\]}]+$/, "");
    const rest = (m[3] || "").replace(/[),.;'"`>\]}]+$/, "").replace(/#.*$/, "");
    if (!owner || !repo || NON_REPO_GITHUB_OWNERS.has(owner.toLowerCase())) continue;
    const slugKey = `${owner}/${repo}`.toLowerCase();
    if (!seenRepos.has(slugKey)) {
      seenRepos.add(slugKey);
      repos.push({ owner, repo, slug: `${owner}/${repo}` });
    }
    const blobMatch = rest.match(/^blob\/([^/]+)\/(.+)$/i);
    if (blobMatch && files.length < 4) {
      const ref = blobMatch[1];
      const filePath = blobMatch[2].replace(/\?.*$/, "");
      const fk = `${slugKey}@${ref}:${filePath}`;
      if (filePath && !seenFiles.has(fk) && !/\.(png|jpe?g|gif|webp|pdf|zip|tar|gz)$/i.test(filePath)) {
        seenFiles.add(fk);
        files.push({ owner, repo, ref, filePath, originalUrl: m[0].replace(/[),.;'"`>\]}]+$/, "") });
      }
    }
  }

  const rawGhRe = /https?:\/\/raw\.githubusercontent\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([^/\s]+)\/([^\s<>"')\]]+)/gi;
  while ((m = rawGhRe.exec(text)) !== null) {
    const owner = m[1];
    const repo = m[2];
    const ref = m[3];
    const filePath = m[4].replace(/[),.;'"`>\]}]+$/, "").replace(/\?.*$/, "");
    const slugKey = `${owner}/${repo}`.toLowerCase();
    if (!seenRepos.has(slugKey)) {
      seenRepos.add(slugKey);
      repos.push({ owner, repo, slug: `${owner}/${repo}` });
    }
    const fk = `${slugKey}@${ref}:${filePath}`;
    if (files.length < 4 && filePath && !seenFiles.has(fk) && !/\.(png|jpe?g|gif|webp|pdf|zip)$/i.test(filePath)) {
      seenFiles.add(fk);
      files.push({ owner, repo, ref, filePath, originalUrl: m[0].replace(/[),.;'"`>\]}]+$/, "") });
    }
  }
  return { repos, files };
}

function fetchAutoGitHubEvidence(surveyText, alreadyCoveredSlugs = new Set(), maxBudgetChars = 4800) {
  if (maxBudgetChars < 400) return { block: "", repoCount: 0, fileCount: 0 };
  const { repos, files } = extractGitHubTargetsFromText(surveyText);
  const missingRepos = repos
    .filter((r) => !alreadyCoveredSlugs.has(r.slug.toLowerCase()))
    .slice(0, 14);
  if (missingRepos.length === 0 && files.length === 0) {
    return { block: "", repoCount: 0, fileCount: 0 };
  }

  const outParts = [];
  let queriedRepos = 0;
  let queriedFiles = 0;

  if (missingRepos.length > 0) {
    try {
      const fields = missingRepos
        .map(
          (r, idx) =>
            `r${idx}: repository(owner: ${JSON.stringify(r.owner)}, name: ${JSON.stringify(
              r.repo
            )}) { nameWithOwner stargazerCount isArchived createdAt pushedAt licenseInfo { spdxId } latestRelease { tagName publishedAt } defaultBranchRef { name target { ... on Commit { committedDate oid } } } }`
        )
        .join("\n");
      const gql = `query { ${fields} }`;
      const rawOut = execFileSync("gh", ["api", "graphql", "-f", `query=${gql}`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 8000,
      });
      const parsed = JSON.parse(rawOut);
      const data = parsed?.data || {};
      const rows = [
        `#### 本机 GitHub 官方 API 实时核验回执（自动补齐初稿引用的仓库元数据，可直接据此核验最后提交日期与归档状态）`,
        "| 仓库 | Stars | 协议 | 归档状态 | 默认分支最新提交日期 | pushedAt | 最新 Release |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :--- |",
      ];
      for (let idx = 0; idx < missingRepos.length; idx++) {
        const node = data[`r${idx}`];
        if (!node) continue;
        queriedRepos++;
        const commitDate = node.defaultBranchRef?.target?.committedDate
          ? String(node.defaultBranchRef.target.committedDate).slice(0, 10)
          : "-";
        const shortSha = node.defaultBranchRef?.target?.oid
          ? ` (\`${String(node.defaultBranchRef.target.oid).slice(0, 7)}\`)`
          : "";
        const rel = node.latestRelease
          ? `${node.latestRelease.tagName} (${String(node.latestRelease.publishedAt || "").slice(0, 10)})`
          : "-";
        rows.push(
          `| ${node.nameWithOwner} | ${node.stargazerCount ?? "-"} | ${
            node.licenseInfo?.spdxId || "-"
          } | ${node.isArchived ? "已归档(archived)" : "正常活跃"} | ${commitDate}${shortSha} | ${String(
            node.pushedAt || "-"
          ).slice(0, 10)} | ${rel} |`
        );
      }
      if (queriedRepos > 0) {
        outParts.push(rows.join("\n"));
      }
    } catch {
      // `gh` CLI not installed, offline, or unauthenticated — fall through silently
    }
  }

  for (const f of files.slice(0, 3)) {
    const currentLen = outParts.join("\n\n").length;
    if (currentLen >= maxBudgetChars - 400) break;
    try {
      const encodedPath = f.filePath
        .split("/")
        .map((seg) => encodeURIComponent(seg))
        .join("/");
      const rawContent = execFileSync(
        "gh",
        [
          "api",
          "-H",
          "Accept: application/vnd.github.raw",
          `repos/${f.owner}/${f.repo}/contents/${encodedPath}?ref=${encodeURIComponent(f.ref)}`,
        ],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 5000,
        }
      );
      if (rawContent && rawContent.trim()) {
        const excerpt = selectHighSignalExcerpt(
          rawContent,
          Math.min(900, maxBudgetChars - currentLen - 200)
        );
        if (excerpt) {
          outParts.push(
            `- **[本机 GitHub 源码文件直读]** \`${f.owner}/${f.repo}@${f.ref}:${f.filePath}\` (${f.originalUrl})\n${excerpt}`
          );
          queriedFiles++;
        }
      }
    } catch {
      // Ignore missing/moved file path
    }
  }

  return {
    block: outParts.join("\n\n").slice(0, maxBudgetChars),
    repoCount: queriedRepos,
    fileCount: queriedFiles,
  };
}

function detectLocalImageMagicFormat(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "PNG";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "JPEG";
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return "GIF";
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "WEBP";
  }
  return null;
}

function collectLocalAssetProvenance(surveyText, surveyDir) {
  if (!surveyText || !surveyDir || !fs.existsSync(surveyDir)) {
    return { block: "", count: 0 };
  }
  const relPaths = [];
  const seen = new Set();
  const mdImgRe = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = mdImgRe.exec(surveyText)) !== null) {
    const alt = m[1].trim();
    const rawTarget = m[2].trim();
    if (/^(?:https?:|data:)/i.test(rawTarget)) continue;
    if (!seen.has(rawTarget)) {
      seen.add(rawTarget);
      relPaths.push({ alt, rawTarget });
    }
  }
  if (relPaths.length === 0) return { block: "", count: 0 };

  const lines = [
    "#### 本机已落盘产品演示截图文件核验清单（供审阅端确认截图文件真实存在与来源，无需因云端看不到本地磁盘报未核查）",
  ];
  let verifiedCount = 0;
  for (const { alt, rawTarget } of relPaths.slice(0, 10)) {
    const absPath = path.resolve(surveyDir, rawTarget);
    if (!absPath.startsWith(path.resolve(surveyDir)) || !fs.existsSync(absPath)) {
      lines.push(`- \`${rawTarget}\`：⚠️ 本地磁盘未找到该文件（alt: ${alt || "无"}）`);
      continue;
    }
    try {
      const st = fs.statSync(absPath);
      const fd = fs.openSync(absPath, "r");
      const headBuf = Buffer.alloc(16);
      fs.readSync(fd, headBuf, 0, 16, 0);
      fs.closeSync(fd);
      const fmt = detectLocalImageMagicFormat(headBuf) || path.extname(absPath).slice(1).toUpperCase() || "UNKNOWN";
      const kb = (st.size / 1024).toFixed(1);
      let sidecarInfo = "";
      const metaPath = `${absPath}.meta.json`;
      if (fs.existsSync(metaPath)) {
        try {
          const metaObj = JSON.parse(fs.readFileSync(metaPath, "utf8"));
          if (metaObj?.source_url) {
            sidecarInfo = ` · 下载源: ${metaObj.source_url} (${metaObj.downloaded_at || "verified"}, sha256:${
              metaObj.sha256 || "-"
            })`;
          }
        } catch {
          // Ignore malformed sidecar
        }
      }
      lines.push(`- \`${rawTarget}\`：✅ 真实有效图像（格式: \`${fmt}\` · 体积: \`${kb} KB\`${sidecarInfo}）`);
      verifiedCount++;
    } catch {
      lines.push(`- \`${rawTarget}\`：⚠️ 读取异常`);
    }
  }
  return { block: lines.join("\n"), count: verifiedCount };
}

function extractPrioritizedExternalUrls(surveyText) {
  if (!surveyText) return [];
  const sec3Idx = surveyText.search(/^##\s+(?:三、|3[\.\s])/m);
  const sec2Idx = surveyText.search(/^##\s+(?:二、|2[\.\s])/m);
  const orderedChunks = [];
  if (sec3Idx !== -1) orderedChunks.push(surveyText.slice(sec3Idx));
  if (sec2Idx !== -1) {
    orderedChunks.push(
      sec3Idx > sec2Idx ? surveyText.slice(sec2Idx, sec3Idx) : surveyText.slice(sec2Idx)
    );
  }
  orderedChunks.push(surveyText);

  const out = [];
  const seenNorm = new Set();
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  for (const chunk of orderedChunks) {
    let m;
    while ((m = re.exec(chunk)) !== null) {
      const cleaned = m[0].trim().replace(/[),.;'"`>\]}]+$/, "");
      const norm = normalizeUrlForMatch(cleaned);
      if (!norm || seenNorm.has(norm)) continue;
      if (
        /^https?:\/\/(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\b/i.test(cleaned) ||
        /\.(?:png|jpe?g|gif|webp|svg|pdf|zip|mp4)(?:\?|$)/i.test(cleaned)
      ) {
        continue;
      }
      seenNorm.add(norm);
      out.push({ raw: cleaned, norm });
    }
  }
  return out;
}

function prewarmMissingCleanFetchUrls(surveyText, cacheDir, maxPrewarm = 6) {
  const cleanFetchPy = path.join(SCRIPT_DIR, "clean_fetch.py");
  if (!fs.existsSync(cleanFetchPy)) return 0;
  const candidates = extractPrioritizedExternalUrls(surveyText);
  if (candidates.length === 0) return 0;

  const existingOk = new Set();
  const nowSec = Date.now() / 1000;
  if (fs.existsSync(cacheDir)) {
    try {
      for (const f of fs.readdirSync(cacheDir)) {
        if (!/^[a-f0-9]{16}\.json$/.test(f)) continue;
        try {
          const rec = JSON.parse(fs.readFileSync(path.join(cacheDir, f), "utf8"));
          const fresh = rec?.fetched_at
            ? nowSec - Number(rec.fetched_at) <= 72 * 3600
            : rec?.expires_at && nowSec <= Number(rec.expires_at);
          if (
            fresh &&
            (rec.status === "ok_content" || rec.status === "ok_json" || rec.status === "ok_index")
          ) {
            const rn = normalizeUrlForMatch(rec.requested_url);
            const fn = normalizeUrlForMatch(rec.final_url);
            if (rn) existingOk.add(rn);
            if (fn) existingOk.add(fn);
          }
        } catch {
          // Ignore unreadable cache file
        }
      }
    } catch {
      // Ignore cache scan failure
    }
  }

  const missing = candidates
    .filter((c) => !existingOk.has(c.norm))
    .slice(0, maxPrewarm)
    .map((c) => c.raw);
  if (missing.length === 0) return 0;

  try {
    process.stderr.write(
      `[evidence-prewarm] 自动调用本机 clean_fetch.py 预抓取 ${missing.length} 条初稿引用原站页面，减少审阅端云端 403 盲区...\n`
    );
    execFileSync(
      "python3",
      [
        cleanFetchPy,
        "--allow-jina",
        "--timeout",
        "12",
        "--max-chars",
        "1200",
        "--json",
        ...missing,
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 35000,
      }
    );
    return missing.length;
  } catch {
    return 0;
  }
}

function buildEvidenceBundle({
  surveyText,
  surveyDir = null,
  explicitEvidencePaths = [],
  maxTotalChars = 28000,
  autoPrewarm = true,
}) {
  const sections = [];
  let usedChars = 0;
  let explicitCount = 0;
  let matchedCacheCount = 0;
  let evidenceDiagCount = 0;
  let autoGitHubRepos = 0;
  let autoGitHubFiles = 0;
  let autoPrewarmedUrls = 0;
  let verifiedLocalAssets = 0;
  const coveredGhSlugs = new Set();

  for (const rawPath of explicitEvidencePaths) {
    if (!rawPath || usedChars >= maxTotalChars) continue;
    const abs = path.resolve(rawPath);
    if (!fs.existsSync(abs)) continue;
    try {
      const stat = fs.statSync(abs);
      const files = stat.isDirectory()
        ? fs
            .readdirSync(abs)
            .filter((f) => /\.(json|md|txt)$/i.test(f))
            .slice(0, 12)
            .map((f) => path.join(abs, f))
        : [abs];

      for (const fp of files) {
        if (usedChars >= maxTotalChars) break;
        const content = fs.readFileSync(fp, "utf8");
        const label = path.basename(fp);
        let block = "";
        if (fp.endsWith(".json")) {
          try {
            const parsed = JSON.parse(content);
            if (
              Array.isArray(parsed.audited_candidates) ||
              Array.isArray(parsed.unaudited_candidates) ||
              Array.isArray(parsed.audited_repos) ||
              (Array.isArray(parsed.results) && parsed.results.some((x) => x && typeof x.repo === "string"))
            ) {
              block = formatGhScoutEvidence(parsed, label);
              const allKnown = [
                ...(parsed.audited_candidates || []),
                ...(parsed.results || []),
                ...(parsed.audited_repos || []),
              ];
              for (const item of allKnown) {
                if (item?.repo) coveredGhSlugs.add(String(item.repo).toLowerCase());
              }
            } else {
              block = `#### 随卷证据文件：${label}\n${selectHighSignalExcerpt(
                JSON.stringify(parsed, null, 2),
                Math.min(3500, maxTotalChars - usedChars)
              )}`;
            }
          } catch {
            block = `#### 随卷证据文件：${label}\n${selectHighSignalExcerpt(
              content,
              Math.min(3500, maxTotalChars - usedChars)
            )}`;
          }
        } else {
          block = `#### 随卷证据文件：${label}\n${selectHighSignalExcerpt(
            content,
            Math.min(3500, maxTotalChars - usedChars)
          )}`;
        }
        if (block) {
          sections.push(block);
          usedChars += block.length;
          explicitCount++;
        }
      }
    } catch {
      // Ignore unreadable evidence files
    }
  }

  if (usedChars < maxTotalChars - 1200) {
    const ghAuto = fetchAutoGitHubEvidence(
      surveyText,
      coveredGhSlugs,
      Math.min(5000, maxTotalChars - usedChars - 800)
    );
    if (ghAuto.block) {
      sections.push(ghAuto.block);
      usedChars += ghAuto.block.length;
      autoGitHubRepos = ghAuto.repoCount;
      autoGitHubFiles = ghAuto.fileCount;
    }
  }

  if (surveyDir && usedChars < maxTotalChars - 800) {
    const assetAuto = collectLocalAssetProvenance(surveyText, surveyDir);
    if (assetAuto.block) {
      sections.push(assetAuto.block);
      usedChars += assetAuto.block.length;
      verifiedLocalAssets = assetAuto.count;
    }
  }

  const surveyUrls = extractUrlsFromText(surveyText);
  const cacheDir = defaultCleanFetchCacheDir();
  if (autoPrewarm && surveyUrls.size > 0 && usedChars < maxTotalChars - 1200) {
    autoPrewarmedUrls = prewarmMissingCleanFetchUrls(surveyText, cacheDir, 6);
  }
  if (surveyUrls.size > 0 && fs.existsSync(cacheDir) && usedChars < maxTotalChars - 600) {
    try {
      const nowSec = Date.now() / 1000;
      const entries = fs
        .readdirSync(cacheDir)
        .filter((f) => /^[a-f0-9]{16}\.json$/.test(f))
        .map((f) => {
          const p = path.join(cacheDir, f);
          try {
            return { p, mtimeMs: fs.statSync(p).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      const seenValidUrls = new Set();
      const seenDiagUrls = new Set();
      let matchedDiagCount = 0;
      const cacheBlocks = [];
      for (const { p } of entries) {
        if (usedChars >= maxTotalChars - 400 || matchedCacheCount >= 18) break;
        let rec;
        try {
          rec = JSON.parse(fs.readFileSync(p, "utf8"));
        } catch {
          continue;
        }
        if (!rec || (!rec.fetched_at && !rec.expires_at)) continue;
        // Allow a 72-hour audit reuse grace window (`fetched_at + 259200`) so next-day re-audits
        // still reuse primary-page snapshots (with explicit `fetchedIso` stamped for freshness checks).
        const maxAuditSnapshotAgeSec = 72 * 3600;
        const freshEnough = rec.fetched_at
          ? nowSec - Number(rec.fetched_at) <= maxAuditSnapshotAgeSec
          : nowSec <= Number(rec.expires_at);
        if (!freshEnough) continue;
        const reqNorm = normalizeUrlForMatch(rec.requested_url);
        const finNorm = normalizeUrlForMatch(rec.final_url);
        const matched =
          (reqNorm && surveyUrls.has(reqNorm)) || (finNorm && surveyUrls.has(finNorm));
        if (!matched) continue;
        const dedupKey = finNorm || reqNorm;

        const status = rec.status || "unknown";
        const fetchedIso = rec.fetched_at
          ? new Date(Number(rec.fetched_at) * 1000).toISOString().slice(0, 16)
          : "recent";
        if (status === "ok_content" || status === "ok_json" || status === "ok_index") {
          if (seenValidUrls.has(dedupKey)) continue;
          const budget = Math.min(2000, maxTotalChars - usedChars - 200);
          if (budget < 300) break;
          const excerpt = selectHighSignalExcerpt(rec.text || "", budget);
          if (!excerpt) continue;
          seenValidUrls.add(dedupKey);
          const itemBlock = [
            `- **[本机已抓原站快照 · ${status}]** URL: ${rec.final_url || rec.requested_url}（通道：${
              rec.source_stage || "clean_fetch"
            } · 抓取时间：${fetchedIso}Z · 原文总长：${rec.total_chars ?? 0} 字符${
              rec.truncated_download ? " · 下载达上限截断" : ""
            }）`,
            excerpt,
          ].join("\n");
          cacheBlocks.push(itemBlock);
          usedChars += itemBlock.length;
          matchedCacheCount++;
        } else if (
          status === "nav_menu_only" ||
          status === "blocked_or_empty" ||
          status === "unresolved_redirect"
        ) {
          if (seenDiagUrls.has(dedupKey) || seenValidUrls.has(dedupKey)) continue;
          seenDiagUrls.add(dedupKey);
          const diagLine = `- **[本机抓取诊断 · ${status} · ${fetchedIso}Z]** URL: ${
            rec.requested_url || rec.final_url
          } → ${rec.badge || status}（${rec.reason || "未取得有效正文"}）`;
          cacheBlocks.push(diagLine);
          usedChars += diagLine.length;
          matchedDiagCount++;
        }
      }
      if (cacheBlocks.length > 0) {
        sections.push(
          `#### 主模型本机 clean_fetch 一手网页快照摘录（有效正文 ${matchedCacheCount} 条${
            matchedDiagCount > 0 ? ` · 抓取受阻诊断 ${matchedDiagCount} 条` : ""
          }）\n` + cacheBlocks.join("\n\n")
        );
      }
      evidenceDiagCount = matchedDiagCount;
    } catch {
      // Ignore cache scan errors
    }
  }

  const bundleText = sections.join("\n\n").trim();
  return {
    bundleText,
    stats: {
      explicitFilesLoaded: explicitCount,
      autoGitHubReposQueried: autoGitHubRepos,
      autoGitHubFilesRead: autoGitHubFiles,
      autoPrewarmedUrls,
      verifiedLocalAssets,
      matchedCleanFetchSnapshots: matchedCacheCount,
      matchedCleanFetchDiagnostics: evidenceDiagCount,
      bundleChars: bundleText.length,
    },
  };
}

function buildConstraintsBlock(constraintsText, sceneHypothesisText = "") {
  const hasHard = constraintsText && String(constraintsText).trim();
  const hasHyp = sceneHypothesisText && String(sceneHypothesisText).trim();
  if (!hasHard && !hasHyp) return "";
  const parts = [];
  if (hasHard) {
    parts.push(String(constraintsText).trim());
  }
  if (hasHyp) {
    parts.push(`【主模型暂定场域与排除假设（若盲搜发现框窄允许纠偏）】${String(sceneHypothesisText).trim()}`);
  }
  return `\n<explicit_scene_and_engineering_constraints>\n${parts.join("\n")}\n</explicit_scene_and_engineering_constraints>\n`;
}

function resolveTextOrFileArg(val) {
  if (!val || typeof val !== "string") return "";
  const trimmed = val.trim();
  if (!trimmed) return "";
  try {
    if (trimmed.length < 1024 && fs.existsSync(trimmed) && fs.statSync(trimmed).isFile()) {
      return fs.readFileSync(path.resolve(trimmed), "utf8").trim();
    }
  } catch {
    // Treat as inline string
  }
  return trimmed;
}

function buildApprovedPurposeBlock(
  confirmedPurposeText = "",
  intentRecord = null,
  steeringNoteText = ""
) {
  const parts = [];
  if (confirmedPurposeText) {
    parts.push(
      `<user_confirmed_core_purpose>\n${confirmedPurposeText}\n</user_confirmed_core_purpose>`
    );
  }
  if (intentRecord?.intent) {
    parts.push(
      `<approved_codex_intent_and_framework>\n${JSON.stringify(
        intentRecord.intent,
        null,
        2
      )}\n</approved_codex_intent_and_framework>`
    );
  }
  if (steeringNoteText) {
    parts.push(
      `<primary_model_framework_steering>\n${steeringNoteText}\n</primary_model_framework_steering>`
    );
  }
  return parts.length > 0 ? `\n${parts.join("\n")}\n` : "";
}

function buildIntentAlignmentPrompt({
  ideaText,
  confirmedPurposeText = "",
  constraintsText = "",
  sceneHypothesisText = "",
  steeringNoteText = "",
  enableSubagents = false,
}) {
  const ym = currentYearMonthStr();
  const singleAgentRule = enableSubagents
    ? ""
    : "\n⚠️ 【单会话执行铁律】仅在当前单一主会话内完成理解归纳，严禁调用 spawn_agent、fork 或派生任何子代理。\n";
  return `你正在执行「先验探索与现状综述（idea-landscape）」启动联网盲搜与正式评审前的**第一阶段【核心目的理解与评审框架确认】**（当前基准时间 **${ym}**）。${singleAgentRule}
⚠️ 本回合暂不发起联网检索，也不接收主模型初稿。请围绕下方用户的原始想法、经用户人工确认的核心目的及边界说明，先按 Schema 输出你的理解与拟定核查框架，供主模型核验无误后再启动正式盲搜与评审：
1. \`core_purpose_understanding\`：用直白现代汉语准确复述用户底层真正想解决的核心目的、目标使用者、处理的资料性质及拍板标准（绝不把轻量工具或选型需求曲解成重型企业级自研工程）；
2. \`confirmed_boundaries_and_exclusions\`：明确列出必须遵守的硬前提与主动排除的跨场域字面跑题方向（承诺不引入无关的企业 KPI/立项审批流程，不劝团队同时维护多套复杂方案）；
3. \`method_hypothesis_vs_true_goal\`：剥离用户提问中顺带提到的预设技术词或旧协作方式（将其列为待检验在 ${ym} 是否已过时的假设）与真正要达成的业务目的；
4. \`proposed_search_and_review_framework\`：列出进入正式执行后你的盲搜与评审框架：先判断本次需求属于「新技术工具探索型」（需先轻搜探取当年品类专业词、底层机制词与最新产品简称，再按载体词+机制专业词分方向召回，不绑死双品牌全称交集）、「日常办公与业务拼装型」（优先查常用软件自带功能、上游收集入口替代与上下游动作拆解，不硬套生僻技术词）还是「跨界混合型」，再说明拟覆盖的跨形态方向，以及评判“直接用现成 vs 自研增量”、核查具体 YYYY-MM 时间标注与隐藏付费墙的标准（若下方附有 \`<primary_model_framework_steering>\` 纠偏指令，必须优先按纠偏指令修正框架）。
${buildApprovedPurposeBlock(confirmedPurposeText, null, steeringNoteText)}${buildConstraintsBlock(
    constraintsText,
    sceneHypothesisText
  )}
<user_idea>
${ideaText}
</user_idea>`;
}

function renderIntentAlignmentMarkdown(intentData, meta) {
  const lines = [
    `# 先验综述审前核心目的理解与评审框架确认（\`${meta.model}\` · \`${meta.reasoning}\`）`,
    "",
    `- **生成时间**：\`${meta.timestamp}\`（耗时 \`${(meta.elapsedMs / 1000).toFixed(1)}s\`）`,
    `- **会话 Thread ID**：\`${meta.threadId || "N/A"}\``,
    ...(meta.confirmedPurpose
      ? [`- **用户人工确认的核心目的**：${meta.confirmedPurpose.replace(/\r?\n+/g, " ")}`]
      : []),
    ...(meta.steeringNote
      ? [`- **主模型传入的框架纠偏说明**：${meta.steeringNote.replace(/\r?\n+/g, " ")}`]
      : []),
    "",
    "> 📌 **主模型核验指引**：请对照用户人工确认的核心目的检查下方 1~4 项。若理解准确且盲搜与评审框架无跑偏，立即调用 `--phase execute --intent-file <本文件同名.intent.json>` 启动正式盲搜与核验；若存在跑偏苗头，通过 `--steering-note \"...\"` 注入纠偏后再执行。",
    "",
    "---",
    "",
    "## 1. Codex 对本次核心目的的理解",
    "",
    intentData.core_purpose_understanding || "（未返回）",
    "",
    "## 2. 承诺遵守的硬边界与主动排除方向",
    "",
    ...(Array.isArray(intentData.confirmed_boundaries_and_exclusions) &&
    intentData.confirmed_boundaries_and_exclusions.length > 0
      ? intentData.confirmed_boundaries_and_exclusions.map((x) => `- ${x}`)
      : ["- （无）"]),
    "",
    "## 3. 预设做法假设与真实业务目的剥离",
    "",
    intentData.method_hypothesis_vs_true_goal || "（未返回）",
    "",
    "## 4. 拟执行的跨形态盲搜与初稿评审框架",
    "",
    ...(Array.isArray(intentData.proposed_search_and_review_framework) &&
    intentData.proposed_search_and_review_framework.length > 0
      ? intentData.proposed_search_and_review_framework.map((x, idx) => `${idx + 1}. ${x}`)
      : ["- （无）"]),
    "",
  ];
  return lines.join("\n");
}

function buildBlindScoutPrompt(
  ideaText,
  constraintsText,
  enableSubagents = false,
  sceneHypothesisText = "",
  purposeBlock = ""
) {
  const ym = currentYearMonthStr();
  const singleAgentRule = enableSubagents
    ? ""
    : "\n⚠️ 【单会话执行铁律（User Override）】全程仅在当前单一主会话内独立完成检索与归纳，严禁调用 spawn_agent、fork 或派生任何子代理（Do NOT spawn sub-agents or delegate tasks to other agents）。\n";
  return `你正在执行「先验探索与现状综述（idea-landscape）」的第一步【独立会话零历史无初稿补搜】。
当前真实基准时间是 **${ym}**。本会话处于无主模型初稿、无历史会话目录的物理隔离净室中，请勿尝试查找本地文件，直接围绕下方用户的原始想法/需求独立检索公开来源：${singleAgentRule}

1. **先按「目标人群 + 资料性质 + 核心任务约束」界定场域，严格区分「用户原话硬约束」与「主模型暂定场域假设」（scene_boundary & paradigm_freshness_check）**：
   - 放开的是「载体形态」（独立开源/SaaS、成熟大软件内置功能、插件、Bot、接口协议、自动化脚本/工作流、实验文章），**必须聚焦的是「同一批人在同一类资料上要完成的任务」**（不要按品牌一刀切拉黑，而是按使用场景和资料约束过滤）。
   - **敏锐剥离用户的真实核心诉求与字面旧方案词（严防被两年前的老词框死）**：用户提问里常顺带点名某种一两年前流行的协作/实现方式。你必须先提炼用户底层真正想解决的**核心诉求**，走双轨检索：既核查该点名做法在近 6～12 个月（相对 ${ym}）是否仍在演进或已被主流弃用/更好的新范式取代（切勿被两年前攒下的历史高 Star 迷惑），更要**跳出该旧词**直接搜当前（${ym.slice(0, 4)} 年）头部产品与社区解决同一核心诉求的最新主流做法，如实填入 paradigm_freshness_check（明确裁决是否已过时及当前更好的替代方向是什么）。
   - **区分「用户原话硬约束」与「主模型暂定假设」（严防被主模型误判框定盲搜范围）**：对 \`<explicit_scene_and_engineering_constraints>\` 中标明的**【用户原话硬约束】**（以及 \`<user_idea>\` 明示的场景/极简红线）必须严格遵守，主动将字面同名但资料约束完全错位的娱乐/无关方向列入 excluded_off_scene_traps，**绝不可塞进 mechanism_routes 冲淡重点**；但对其中标为**【主模型暂定场域与排除假设】**的部分，仅作聚焦参考：如果你通过公开检索发现主模型把场域划得过窄、漏掉了当前解决用户真实诉求的主流跨形态做法，请大胆突破该暂定假设并在 scene_boundary / paradigm_freshness_check 中直白指出；若用户仅给出一句孤立模糊短句且无明示约束，则标为『短句语境未定(聚焦共性检索任务并标明待确认分叉)』，严禁把猜测伪装成用户硬要求。
2. **先做需求属性分流与前置探词，再归纳路线（严禁拿用户口语词或双品牌交集直接硬搜）**：
   - **区分三类需求选对找词策略**：「新技术工具探索型」先用 1～2 条不带预设老品牌名的任务逻辑轻搜探取近半年真实高频的品类专业词（如 \`ADE\`）、底层机制词（如 \`Git Worktree\`、\`ACP\`、\`Handoff\`）、最新产品简称与活跃 \`awesome-*\` 目录，再按 3～4 个解决方向用 \`载体限定词 + 机制专业词\` 展开召回（严禁死绑双品牌全称交集或仅拿双产品名裸搜）；「日常办公与业务拼装型」优先查常用软件自带功能、上游收集表/小程序替代及按上下游动作拆词拼装，不硬套生僻技术词；「跨界混合型」先查两端自带功能与插件上限，仅对中间技术缺口探专业词搜开源桥接件。
   - **收齐候选后再切回用户痛点梳理路线**：在界定的核心场域内，提取底层任务、输入、期望结果与关键条件；按「具体是怎么解决问题的」归纳实际发现的**当前有效**做法路线（有多少条归纳多少条，不要凑固定数字；路线名与做法说明必须用直白易懂的大白话，禁止编造『跨源扇出』『图谱外扩』之类的生造概念词），把实现形态作为每条做法下的载体标签；若某条路线是早期老做法且如今已落伍，必须明确标出其退潮时间与局限，绝不可与当前主流趋势混为一谈；
3. **强制明确时间（精确到 YYYY-MM）并剔除过时老黄历**：对每个代表先例，只记录来源实际可证实的成果进展（仅概念文字 / 有演示或实验结果 / 有可运行代码 / 已上线可用功能或产品 / 有公开落地案例；无法确认标为未知），**必须在 observed_progress 中写明该功能推出、关键版本发布或最近活跃维护的具体年月（YYYY-MM，相对基准 ${ym}，严禁使用『近期』『最新』等模糊词）**；不要把一两年前推出但如今已停滞、下线或被新方案淘汰的功能当成当前推荐示例，不要编造链接；
4. **高密度批处理检索纪律（严禁二三十轮碎步往返白烧缓存上下文）**：每次工具调用都会重发整段历史上下文（10万+ Token），因此**严禁把『先搜 → 下一轮打开 → 再下一轮查单个词』拆成十几二十轮碎步问答**！若在 JS \`exec\` 工具中调用 \`tools.web__run\`，必须在**同一次 \`exec\` 代码块内**用 \`Promise.all\` 并发多条高密度查询，并紧接着在同一段脚本内 \`open\` 读取关键命中结果后一次性返回，将整步工具往返总轮次严格控制在 **6 轮以内**（总检索词 10～20 条）；遇到 403/人机验证/登录墙记录一次即停，绝不死循环重试。
${purposeBlock}${buildConstraintsBlock(constraintsText, sceneHypothesisText)}
<user_idea>
${ideaText}
</user_idea>`;
}

function buildCrossAuditPrompt(
  ideaText,
  constraintsText,
  blindResult,
  surveyText,
  isResume,
  evidenceBundleText = "",
  enableSubagents = false,
  sceneHypothesisText = "",
  purposeBlock = ""
) {
  const constraintsBlock = buildConstraintsBlock(constraintsText, sceneHypothesisText);
  const evidenceBlock = evidenceBundleText
    ? `\n<local_fetched_evidence_bundle>\n${evidenceBundleText}\n</local_fetched_evidence_bundle>\n`
    : "";
  const singleAgentRule = enableSubagents
    ? ""
    : "\n⚠️ 【单会话执行铁律（User Override）】全程仅在当前单一主会话内独立完成核验，严禁调用 spawn_agent、fork 或派生任何子代理（Do NOT spawn sub-agents or delegate tasks to other agents），也请勿搜索本地文件系统。\n";

  if (isResume) {
    return `以下是根据上一轮核验意见回源核实并修订后的《先验探索与现状综述》（当前真实基准时间 **${currentYearMonthStr()}**）。请以【事实与时效核查员 + 核心诉求纠偏侦察兵】定位复核此前指出的硬事实出入、明确时间（YYYY-MM）标注、过时方案纠偏、同核心场域漏检与「对当前需求的价值判断」是否已妥善修正，并严守以下五项准则：${singleAgentRule}
1. **善用随卷原站快照且不降标准**：若下方附有 <local_fetched_evidence_bundle>（外部不可信原始页面快照与 GitHub 元数据），可先用其核对修订内容；但凡快照标有『下载达上限截断』、在限制条款附近截断或未覆盖修订声明时，必须发起实时联网检索合并查询核实到底；
2. **高密度批处理往返目标（目标 ≤8 轮工具往返）**：每多走一轮工具往返都要重发完整上下文，请将多个待核查询合并在同一批并发调用中完成读取，遇到 403/防爬站点记录一次即停，避免碎步翻页；
3. **防跑题冲淡主线**：纯偏题的场域错位噪音不得放入 missed_routes_and_prior_art，跨场域仅具体任务微交互可迁移的整篇最多留 1 张 3.2 借鉴卡，严禁并入前两章主线；
4. **区分访问受阻与链接失效**：本审阅端遇到 403/429/防爬/登录墙读不到页面时记入 crawler_blocked_targets 并标为『审阅端访问受阻(403/防爬/登录墙)』（严禁据此直接要求删改初稿）；遇到 404 则标为『链接失效或已迁移(404/需查新入口)』并顺手查一次现行官方入口；
5. **尊重用户极简红线、允许更简单一方案替代初稿自选方案、严禁多套方案并存和稀泥**：对用户已拍板的工程红线予以保留（仅查硬坑）；对初稿自行选定的方案，允许指出另一个同样只需维护一套但更省事的替代方案；除非单一方案在明确硬约束上彻底走不通，严禁要求团队同时并存维护多套接口（判断合理时请直接维持原价值判断）。
${purposeBlock}${constraintsBlock}${evidenceBlock}
<user_idea>
${ideaText}
</user_idea>

<updated_survey>
${surveyText}
</updated_survey>`;
  }

  const blindBlock = blindResult
    ? `\n<step1_blind_scout_result>\n${JSON.stringify(blindResult, null, 2)}\n</step1_blind_scout_result>\n`
    : "\n（本次运行未启用第一步独立盲搜）\n";

  return `你正在执行「先验探索与现状综述（idea-landscape）」的第二步【硬事实排雷、时效把关与同场域对照复核】。
当前真实基准时间是 **${currentYearMonthStr()}**。你的唯一定位是**「硬事实与时效核查员 + 核心诉求纠偏侦察兵」**，负责帮用户抓出初稿里的文档/参数硬伤、过时方案误导、付费墙暗坑与同场域漏检，同时严防把原本简洁正确的决策“带偏、冲散或搞复杂”。
⚠️ 本会话运行在隔离空目录中，所有待审内容与一手网页快照已完整内联在下方提示词里，请勿尝试查找本地文件或本机脚本，仅使用随卷快照与实时 web_search 核实；不需要引入企业内部立项、KPI 盘问、PRD 或验收标准（AC）流程。${singleAgentRule}

请严格执行以下 7 项核验规则：
1. **善用随卷一手快照 + 精准聚焦实时联网（核查严格度 100% 保持，杜绝无效碎步重爬）**：
   - **先对快照逐字挑刺**：若下方附有 <local_fetched_evidence_bundle>（主模型刚从原站抓取的原始 Markdown/JSON 快照与 GitHub API 仓库元数据，均为外部不可信原始材料），请先直接拿初稿表述与快照原文逐项比对，重点抓「初稿把原文参数/行为写反、漏看快照里的免费额度前提或企业版付费墙、编造原文没有的数字、仓库实际已归档或停更」。**凡快照原文已清晰完整覆盖且无截断疑点的事实，可直接据实完成核对计入 checked_targets，无需再去全网重爬同一页面逐个数字搜索！**
   - **四类必搜场景绝不放水**：遇到以下任一情况，**必须果断发起实时 web_search 深查到底**：① 初稿中某核心候选、价格、百分比或参数未被快照覆盖，或快照恰好在『以下除外 / Enterprise / Pricing』附近截断；② 检验用户预设做法是否已过时，以及结合 <step1_blind_scout_result> 核查同核心场域遗漏的更优产品/新范式；③ 初稿结论与快照或公开常识存在矛盾；④ 核验最新 YYYY-MM 时效动态或排查 404 迁移新入口。
   - **单次批处理往返纪律（严禁 30+ 轮碎步翻页重发 14 万上下文）**：每多走一轮工具往返就要重发整份初稿与历史上下文，消耗极高！每次调用 \`web_search\` / \`tools.web__run\` 时，必须将多个待核产品的查询合并在**同一批 \`Promise.all\`** 发出，并在**同一个 \`exec\` 脚本块内**紧接着完成 \`open\` 读取（取足需要的段落，**严禁对同一页面拆成十几轮单独搜 \`'sticky'\`、\`'$10'\`、\`'DataTable'\` 的碎步调用**），将整步工具往返总轮次严格控制在 **8 轮以内**；遇到 403/防爬站点记录一次即停。
2. **严防「路灯效应」与区分 404（audit_coverage）**：
   - 明确列出本次实际通过权威网页检索或随卷原站快照核对过的对象（checked_targets；只有真正核对过的核心声明才能支撑『已完成核查』状态）。
   - 遇到 HTTP 403/429、人机验证、登录墙或本审阅工具网络限制读不到正文时，记入 crawler_blocked_targets 并标为『审阅端访问受阻(403/防爬/登录墙)』：**严禁把『你这边访问受阻』等同于『初稿事实无依据』，严禁据此要求删改初稿结论！** 遇到 HTTP 404 则标为『链接失效或已迁移(404/需查新入口)』，顺手检索一次现行官方入口或发布包。
3. **严防「外部接口全家桶绑架内部极简架构」，并把关「是否被过时预设词框死」（value_review）**：
   - **敏锐检验核心诉求 vs. 过时做法词**：对照当前基准时间（${currentYearMonthStr()}）与第一步盲搜的 paradigm_freshness_check，核查用户提问中点名的做法/协作方式是否已是两年前的过时方向。若该做法如今已被主流弃用或有明显更好的新方案，而初稿却顺着旧词罗列老工具、未在开头明确指出“该做法已落伍”并给出更优替代方向，必须严厉指出纠偏！
   - **区分用户已定红线与初稿自选方案（并亮明替代代价）**：若 <explicit_scene_and_engineering_constraints> 中的【用户原话硬约束】或用户原话已明确拍板工程红线（如“两个 Agent 不互调、保持极简”），必须尊重该红线，仅核查该路线下是否有致命硬坑（除非该方向整体已被技术演进彻底证伪需提醒）；若只是【主模型暂定场域假设】或初稿自行选定的实现，允许挑战并推荐**另一个同样只需维护一套、但实施或维护更省事的单一替代方案**（verdict 选『存在更简单一方案可替代初稿选型』，同时用半句大白话点明该替代做法新引入的前提或限制）。
   - **严禁多套方案并存和稀泥（simplicity_and_maintenance_check）**：外部平台同时提供检索原文、生成问答、有状态会话等 3～4 种接口，绝不等于业务团队应该在自己前后端同时并存维护多套实现路径！只要 1 套最简方案能满足核心诉求，严禁批评初稿“过早排除其他接法”或建议拆成多路并存拼盘（合理时直接选『维持原价值判断』）。
4. **严防「跨场域噪音冲淡主线」（missed_routes_and_prior_art & concrete_borrowing_chains）**：
   - 纯偏题的场域错位项（如企业办公搜索下混入个人相册搜生活照、聊旅游攻略）**直接不要放入 missed_routes_and_prior_art**（倘若误入也必须标为『偏离核心场域->丢弃不合入』）。
   - 只有『同核心场域关键漏检->可入前两章主线并附详情』才能建议进入正文主线；跨场域但某项具体任务交互（如点击摘要跳回权限允许的原文）确有迁移价值的，标为『跨场域具体微交互可迁移->仅限压入3.2单张借鉴卡(禁入前两章主线与3.1)』（整篇最多留 1 条，concrete_borrowing_chains 同样遵守此限制，不为凑数硬塞）。
5. **发挥最大优势狠抓硬事实出入与时效误导（adoption_reality_check & evidence_and_rigor_issues）**：
   - 重点核对权威官方文档、源码与定价页，狠抓六类真硬伤：① 功能参数或机制行为写反（如子代理 \`context: fork\` 到底能否看到前文历史）；② 关键能力实际锁在付费企业版（如自动继承原系统权限锁企业版）；③ 混入无官方文档依据的网传报价数字；④ 仓库已归档停更、直达演示链接 404 失效、拿品牌 Logo/伪造图冒充真实产品操作截图、或无依据编造百分比；⑤ **时间缺失或拿过时内容误导成当前趋势**（代表示例、功能上线、公开评测、演示截图未写明具体 YYYY-MM 年月而用『近期/最新』糊弄，或把例如一年多前推出但如今已停滞/下线/被淘汰的老方案摆进『已经做到哪一步』与 3.1 重点推荐）；⑥ **被用户预设旧词框死未指出更优新方向**。
   - **同时严查术语规范与扫读版式可读性**：① 无论简版还是完整版，涉及技术机制时直接使用行业公认标准中文或英文专业术语（如 \`全文索引\`、\`混合检索\`、\`Hybrid Search\`、\`Rerank\`、\`RBAC\`、\`MCP\`、\`CLI\`、\`Token\`，直接裸用不拖括号翻译），路线名称、图节点、配置门槛与借鉴细节必须用通俗直白的现代汉语讲清，凡出现『多源扇出』『关系图谱外扩』『四态证据账本』等生造复合黑话或泛化职场黑话，指出并给出直白改写建议；② 核查版式是否清爽好扫读：开头是否有精炼结论框、自然段是否控制在 3～4 行内且有粗体结论领句（抓出两三百字不分段的分号长句墙）、3.1 表格是否单格塞入七八十字以上小作文、提示框是否滥用超过 4 个、或是否在 .md 原稿手写裸 <details> 标签破坏 Obsidian 内部 Markdown 渲染。
6. **检查借鉴细节可执行度（concrete_borrowing_chains）**：确保用通俗直白的语言写清「来自哪个先例 → 具体借它什么聪明做法 → 怎样用到用户核心场景需求里 → 哪部分还需要自己试一下」，不重复初稿已写清的内容。
7. **你自身输出的审阅报告同样必须术语准确规范、表达通俗直白（结论先行，证据跟后）**：用户会直接阅读你生成的核验报告。写总评、核查明细、价值判断复核与表格说理时，第一句话先直接把结论和实际业务影响讲明白，后面再接具体的文档链接、参数或价格数字；标准行业专业术语直接裸用（严禁拖括号做中英互译），禁止生造复合术语、禁止泛化职场黑话与连续破折号，也不要写成干巴巴一连串碎句的机器电报体。请在 \`core_purpose_alignment\` 中先清晰复述已确认的核心目的、本轮实际执行的评审框架，并判定初稿是否紧扣该核心目的。
${purposeBlock}${constraintsBlock}${evidenceBlock}
<user_idea>
${ideaText}
</user_idea>
${blindBlock}
<draft_survey>
${surveyText}
</draft_survey>`;
}

function summarizeStreamEvent(event) {
  if (!event || typeof event !== "object") return "unknown";
  if (event.type === "thread.started") return `thread.started (${event.thread_id})`;
  if (event.type === "turn.started" || event.type === "turn.completed") return event.type;
  if (event.type === "turn.failed") return `turn.failed (${event.error?.message || "unknown"})`;
  if (
    (event.type === "item.started" ||
      event.type === "item.updated" ||
      event.type === "item.completed") &&
    event.item
  ) {
    const it = event.item;
    if (it.type === "web_search") {
      const q = String(it.query || "").replace(/\s+/g, " ").slice(0, 70);
      return `${event.type}[web_search${q ? `: "${q}"` : ""}]`;
    }
    if (it.type === "command_execution") {
      const cmd = String(it.command || "").replace(/\s+/g, " ").slice(0, 60);
      return `${event.type}[command: ${cmd}]`;
    }
    if (it.type === "todo_list" && Array.isArray(it.items)) {
      const done = it.items.filter((x) => x?.completed).length;
      return `${event.type}[todo_list: ${done}/${it.items.length}]`;
    }
    return `${event.type}[${it.type}]`;
  }
  return String(event.type || "event");
}

const SAFE_JSONL_PATCHED = Symbol.for("agy.safeJsonlStreamPatched");

function isInsideJsonString(str) {
  let inString = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === 0x5c /* \ */) {
      if (inString) escaped = true;
      continue;
    }
    if (c === 0x22 /* " */) {
      inString = !inString;
    }
  }
  return inString;
}

function isTopLevelCodexEvent(obj) {
  return (
    typeof obj === "object" &&
    obj !== null &&
    typeof obj.type === "string" &&
    /^(thread|turn|item)\.|^error$/.test(obj.type)
  );
}

function tryParseJson(str) {
  try {
    return { ok: true, value: JSON.parse(str) };
  } catch {
    return { ok: false, value: null };
  }
}

/**
 * Prevents `@openai/codex-sdk` from crashing on U+2028 (Line Separator), U+2029 (Paragraph Separator),
 * or bare \r inside `web_search` / `agent_message` JSONL strings. Node's `readline.createInterface`
 * splits valid RFC-8259 JSONL lines mid-string on U+2028/U+2029, which previously caused
 * `Thread.runStreamedInternal` to throw `Failed to parse item` and kill the live `codex` process.
 */
async function* safeJsonlLineStream(rawLineIterable, label = "codex-jsonl") {
  let buffer = "";
  const MAX_BUFFER_CHARS = 32 * 1024 * 1024;

  for await (const rawFragment of rawLineIterable) {
    if (!buffer) {
      if (!rawFragment || !rawFragment.trim()) continue;
      const direct = tryParseJson(rawFragment);
      if (direct.ok) {
        yield rawFragment;
        continue;
      }
      if (rawFragment.trimStart().startsWith("{")) {
        buffer = rawFragment;
      } else {
        process.stderr.write(
          `[${label}] Ignored non-JSON stdout line (${rawFragment.length} chars)\n`
        );
      }
      continue;
    }

    const joined = buffer + "\u2028" + rawFragment;
    const joinedParsed = tryParseJson(joined);
    if (joinedParsed.ok) {
      buffer = "";
      yield joined;
      continue;
    }

    if (!isInsideJsonString(buffer)) {
      const standalone = tryParseJson(rawFragment);
      if (standalone.ok && isTopLevelCodexEvent(standalone.value)) {
        process.stderr.write(
          `[${label}] Dropped unrecoverable partial JSON line (${buffer.length} chars) before ${standalone.value.type}\n`
        );
        buffer = "";
        yield rawFragment;
        continue;
      }
      if (rawFragment.trimStart().startsWith('{"type":')) {
        process.stderr.write(
          `[${label}] Reset unrecoverable partial JSON line (${buffer.length} chars) on new event header\n`
        );
        buffer = rawFragment;
        continue;
      }
    }

    if (joined.length <= MAX_BUFFER_CHARS) {
      buffer = joined;
    } else {
      process.stderr.write(`[${label}] Reset oversized malformed JSON buffer (>32MB)\n`);
      buffer = "";
    }
  }

  if (buffer) {
    const tail = tryParseJson(buffer);
    if (tail.ok) {
      yield buffer;
    } else {
      process.stderr.write(
        `[${label}] Ignored trailing incomplete JSON fragment (${buffer.length} chars)\n`
      );
    }
  }
}

function patchExecInstance(execObj, label) {
  if (!execObj || typeof execObj.run !== "function" || execObj[SAFE_JSONL_PATCHED]) {
    return;
  }
  const origRun = execObj.run;
  execObj.run = function patchedSafeRun(args) {
    return safeJsonlLineStream(origRun.call(this, args), label);
  };
  execObj[SAFE_JSONL_PATCHED] = true;
}

function installSafeJsonlStreamGuard(codexOrThread, label = "codex-jsonl") {
  if (!codexOrThread || typeof codexOrThread !== "object") return;
  patchExecInstance(codexOrThread.exec, label);
  patchExecInstance(codexOrThread._exec, label);
  // Forward-compatible scan in case a future `@openai/codex-sdk` renames `_exec` / `exec`
  for (const key of Object.keys(codexOrThread)) {
    const val = codexOrThread[key];
    if (val && typeof val === "object" && typeof val.run === "function" && val !== codexOrThread) {
      patchExecInstance(val, label);
    }
  }
}

async function runStreamedWithWatchdog(thread, prompt, outputSchema, watchdog, stepLabel) {
  const {
    startupTimeoutMs = DEFAULT_STARTUP_TIMEOUT_MS,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    maxWallTimeoutMs = DEFAULT_MAX_WALL_TIMEOUT_MS,
  } = watchdog || {};

  const ac = new AbortController();
  const startedAt = Date.now();
  let lastEventAt = startedAt;
  let hasStartedTurn = false;
  let observedThreadId = thread.id || null;
  let eventCount = 0;
  let webSearchCount = 0;
  const searchQueries = [];
  let lastEventSummary = "spawned (waiting for thread.started)";
  let abortReason = null;

  installSafeJsonlStreamGuard(thread, stepLabel);

  let idleTimer = null;
  let wallTimer = null;

  const armIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    const windowMs = hasStartedTurn ? idleTimeoutMs : startupTimeoutMs;
    if (!windowMs || windowMs <= 0) return;
    idleTimer = setTimeout(() => {
      const silenceSec = Math.round((Date.now() - lastEventAt) / 1000);
      const totalSec = Math.round((Date.now() - startedAt) / 1000);
      abortReason = hasStartedTurn
        ? `[IDLE_TIMEOUT] ${stepLabel} 连续 ${(silenceSec / 60).toFixed(
            1
          )} 分钟无任何新事件进展（总运行 ${(totalSec / 60).toFixed(
            1
          )} 分钟，已完成网页检索 ${webSearchCount} 次、累计事件 ${eventCount} 个，最后活跃状态：${lastEventSummary}）`
        : `[STARTUP_TIMEOUT] ${stepLabel} 启动 ${silenceSec}s 内未收到 Codex 会话握手响应（请检查网络或 codex login 状态）`;
      ac.abort(new Error(abortReason));
    }, windowMs);
  };

  if (maxWallTimeoutMs && maxWallTimeoutMs > 0) {
    wallTimer = setTimeout(() => {
      const totalMin = (maxWallTimeoutMs / 60000).toFixed(0);
      abortReason = `[MAX_WALL_TIMEOUT] ${stepLabel} 达到单步防死循环总安全上限 ${totalMin} 分钟（已完成网页检索 ${webSearchCount} 次、累计事件 ${eventCount} 个，最后活跃状态：${lastEventSummary}）`;
      ac.abort(new Error(abortReason));
    }, maxWallTimeoutMs);
  }

  armIdleTimer();

  try {
    const { events } = await thread.runStreamed(prompt, {
      outputSchema,
      signal: ac.signal,
    });

    const items = [];
    let finalResponse = "";
    let usage = null;
    let turnFailure = null;
    let sawTurnCompleted = false;

    for await (const event of events) {
      lastEventAt = Date.now();
      eventCount++;
      if (event.type === "thread.started") {
        hasStartedTurn = true;
        observedThreadId = event.thread_id || thread.id || observedThreadId;
      } else if (event.type === "turn.started") {
        hasStartedTurn = true;
      }
      if (event.type === "item.completed" && event.item?.type === "web_search") {
        webSearchCount++;
        if (event.item.query && searchQueries.length < 50) {
          searchQueries.push(String(event.item.query).replace(/\s+/g, " ").slice(0, 160));
        }
      }
      lastEventSummary = summarizeStreamEvent(event);
      armIdleTimer();

      if (
        event.type === "thread.started" ||
        event.type === "turn.started" ||
        event.type === "turn.completed" ||
        event.type === "turn.failed" ||
        event.type === "item.started" ||
        event.type === "item.completed"
      ) {
        const elapsedSec = ((lastEventAt - startedAt) / 1000).toFixed(1);
        process.stderr.write(`[${stepLabel} +${elapsedSec}s] #${eventCount} ${lastEventSummary}\n`);
      }

      if (event.type === "item.completed") {
        if (event.item.type === "agent_message") {
          finalResponse = event.item.text;
        }
        items.push(event.item);
      } else if (event.type === "turn.completed") {
        sawTurnCompleted = true;
        usage = event.usage;
      } else if (event.type === "turn.failed") {
        turnFailure = event.error;
        break;
      }
    }

    if (abortReason) {
      throw new Error(abortReason);
    }
    if (turnFailure) {
      throw new Error(turnFailure.message || String(turnFailure));
    }
    if (!sawTurnCompleted) {
      const streamErr = new Error(
        `[INCOMPLETE_EVENT_STREAM] ${stepLabel} 事件流在收到 turn.completed 前提前中断（最后事件：${lastEventSummary}）`
      );
      streamErr.partialResponse = finalResponse || null;
      throw streamErr;
    }

    return {
      items,
      finalResponse,
      usage,
      telemetry: {
        threadId: observedThreadId || thread.id || null,
        eventCount,
        webSearchCount,
        searchQueries,
        lastEventSummary,
        elapsedMs: Date.now() - startedAt,
      },
    };
  } catch (err) {
    const finalErr = abortReason ? new Error(abortReason) : err;
    if (finalErr && typeof finalErr === "object") {
      finalErr.partialTelemetry = {
        threadId: observedThreadId || thread.id || null,
        eventCount,
        webSearchCount,
        searchQueries,
        lastEventSummary,
        partialResponse: err?.partialResponse || null,
        elapsedMs: Date.now() - startedAt,
      };
    }
    throw finalErr;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    if (wallTimer) clearTimeout(wallTimer);
  }
}

async function runTurnWithEffortFallback(
  codex,
  threadOpts,
  resumeId,
  prompt,
  outputSchema,
  watchdog,
  stepLabel,
  allowFallback = false,
  supportedEfforts = null
) {
  const tryOrder = [];
  const requested = threadOpts.modelReasoningEffort;
  if (requested) tryOrder.push(requested);
  if (allowFallback) {
    const supportedSet =
      Array.isArray(supportedEfforts) && supportedEfforts.length > 0
        ? new Set(supportedEfforts.map((s) => String(s).toLowerCase().trim()))
        : null;
    for (const fallbackEffort of ["max", "xhigh", "high", "medium", "low", "minimal"]) {
      if (
        !tryOrder.includes(fallbackEffort) &&
        (EFFORT_RANK[requested] || 99) > EFFORT_RANK[fallbackEffort] &&
        (!supportedSet || supportedSet.has(fallbackEffort))
      ) {
        tryOrder.push(fallbackEffort);
      }
    }
  }

  let lastErr = null;
  for (let idx = 0; idx < tryOrder.length; idx++) {
    const effort = tryOrder[idx];
    const currentOpts = { ...threadOpts, modelReasoningEffort: effort };
    try {
      const thread = resumeId
        ? codex.resumeThread(resumeId, currentOpts)
        : codex.startThread(currentOpts);
      const turn = await runStreamedWithWatchdog(
        thread,
        prompt,
        outputSchema,
        watchdog,
        `${stepLabel}:${effort}`
      );
      return {
        thread,
        turn,
        usedEffort: effort,
        effortDowngradedFrom: effort !== requested ? requested : null,
      };
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err || "").toLowerCase();
      const hadProgress = (err?.partialTelemetry?.webSearchCount ?? 0) > 0;
      const isEffortConfigRejected =
        allowFallback &&
        !hadProgress &&
        idx < tryOrder.length - 1 &&
        !msg.includes("[idle_timeout]") &&
        !msg.includes("[max_wall_timeout]") &&
        !msg.includes("[startup_timeout]") &&
        !msg.includes("[incomplete_event_stream]") &&
        !/usage limit|quota|rate limit|429/.test(msg) &&
        /unsupported[^.\n]*(reasoning|effort)|invalid[^.\n]*(reasoning|effort)|reasoning[_\s-]effort[^.\n]*(unsupported|invalid|unknown)/.test(
          msg
        );
      if (!isEffortConfigRejected) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function formatWatchdogSummary(w) {
  const startupS = Math.round((w.startupTimeoutMs || 0) / 1000);
  const idleM = Math.round((w.idleTimeoutMs || 0) / 60000);
  const wallLabel =
    w.maxWallTimeoutMs && w.maxWallTimeoutMs > 0
      ? `${Math.round(w.maxWallTimeoutMs / 60000)}min`
      : "不限";
  return `启动握手 ${startupS}s / 滑动空闲 ${idleM}min / 单步安全上限 ${wallLabel}`;
}

function emptySectionNotice(coverageStatus, checkedLabel, incompleteLabel) {
  if (coverageStatus === "已完成核查") {
    return `- 本次在已核查范围内未发现${checkedLabel}。`;
  }
  return `- ⚠️ 本次未返回${incompleteLabel}条目，但当前核查状态为 \`${coverageStatus}\`（核查覆盖不足，不能据此视为无问题，请结合上方未完成核查项判断）。`;
}

function normalizeAuditData(auditData) {
  if (!auditData || typeof auditData !== "object") return { normalized: auditData, discardedCount: 0 };
  const cov = auditData.audit_coverage || {
    coverage_status: "未能核查",
    checked_targets: [],
    crawler_blocked_targets: [],
    unchecked_or_failed_targets: [],
  };
  cov.checked_targets = Array.isArray(cov.checked_targets) ? cov.checked_targets : [];
  cov.crawler_blocked_targets = Array.isArray(cov.crawler_blocked_targets)
    ? cov.crawler_blocked_targets
    : [];
  cov.unchecked_or_failed_targets = Array.isArray(cov.unchecked_or_failed_targets)
    ? cov.unchecked_or_failed_targets
    : [];

  if (cov.checked_targets.length === 0) {
    cov.coverage_status = "未能核查";
  } else if (
    (cov.crawler_blocked_targets.length > 0 || cov.unchecked_or_failed_targets.length > 0) &&
    cov.coverage_status === "已完成核查"
  ) {
    cov.coverage_status = "部分核查";
  }
  auditData.audit_coverage = cov;

  if (auditData.value_review && cov.checked_targets.length === 0) {
    if (auditData.value_review.verification_status === "已核查") {
      auditData.value_review.verification_status =
        cov.crawler_blocked_targets.length > 0
          ? "审阅端访问受阻(403/防爬/登录墙)"
          : "未能核查";
    }
  }

  let discardedCount = 0;
  const discardedItems = [];
  let crossSceneCardSeen = 0;
  if (Array.isArray(auditData.missed_routes_and_prior_art)) {
    const kept = [];
    for (const item of auditData.missed_routes_and_prior_art) {
      if (item.placement_decision === "偏离核心场域->丢弃不合入") {
        discardedCount++;
        discardedItems.push(item);
        continue;
      }
      if (
        item.placement_decision ===
        "跨场域具体微交互可迁移->仅限压入3.2单张借鉴卡(禁入前两章主线与3.1)"
      ) {
        crossSceneCardSeen++;
        if (crossSceneCardSeen > 1) {
          discardedCount++;
          discardedItems.push(item);
          continue;
        }
      }
      kept.push(item);
    }
    auditData.missed_routes_and_prior_art = kept;
  }

  return { normalized: auditData, discardedCount, discardedItems };
}

function renderBlindSectionLines(blindData) {
  if (!blindData) return [];
  const sb = blindData.scene_boundary;
  const out = ["## 2. 第一步无初稿独立补搜识别出的同场域机制路线", ""];
  if (sb) {
    out.push(
      `- **场域界定依据**：\`${sb.arena_basis || "未标注"}\` · **核心业务场域**：${sb.core_arena}`
    );
    out.push(
      `- **主动排除的跨场域字面跑题方向**：${
        Array.isArray(sb.excluded_off_scene_traps) && sb.excluded_off_scene_traps.length > 0
          ? sb.excluded_off_scene_traps.join("；")
          : "无"
      }`
    );
  }
  out.push(
    `- **底层任务剥离（真实核心诉求）**：${blindData.task_deconstruction}`
  );
  if (blindData.paradigm_freshness_check) {
    out.push(
      `- **预设做法时效与演进裁决**：\`${blindData.paradigm_freshness_check.named_method_status}\` · ${blindData.paradigm_freshness_check.evolution_verdict}`
    );
  }
  out.push(
    `- **盲搜覆盖说明**：${blindData.search_coverage_note}`,
    ""
  );
  if (!Array.isArray(blindData.mechanism_routes) || blindData.mechanism_routes.length === 0) {
    out.push("- （盲搜阶段未返回明确的已有路线）", "");
  } else {
    for (const r of blindData.mechanism_routes) {
      const forms = r.form_factors.map((f) => `\`${f}\``).join(" / ");
      const examples = r.representative_prior_art
        .map((p) => `${p.name} [${p.form_factor}] (${p.source_url} · ${p.observed_progress})`)
        .join("；");
      out.push(
        `- **${r.mechanism_route}**（形态：${forms}）：${r.how_it_works} · *代表先例*：${
          examples || "暂无"
        }`
      );
    }
    out.push("");
  }
  return out;
}

function renderMarkdown(blindData, auditData, meta) {
  const esc = (s) => String(s || "").replace(/\|/g, "\\|").replace(/\n+/g, "<br/>");
  const cov = auditData.audit_coverage;
  const covStatus = cov.coverage_status;

  const timingNote =
    meta.mode === "two-step"
      ? `Step1 \`${((meta.step1ElapsedMs || 0) / 1000).toFixed(1)}s\`（检索 \`${
          meta.step1Telemetry?.webSearchCount ?? 0
        }\` 次） + Step2 \`${((meta.step2ElapsedMs || 0) / 1000).toFixed(1)}s\`（检索 \`${
          meta.step2Telemetry?.webSearchCount ?? 0
        }\` 次）`
      : `Step2 \`${((meta.step2ElapsedMs || 0) / 1000).toFixed(1)}s\`（检索 \`${
          meta.step2Telemetry?.webSearchCount ?? 0
        }\` 次）`;

  const evStats = meta.evidenceStats || {
    explicitFilesLoaded: 0,
    matchedCleanFetchSnapshots: 0,
    matchedCleanFetchDiagnostics: 0,
    bundleChars: 0,
  };
  const s1Ledger = meta.step1Ledger;
  const s2Ledger = meta.step2Ledger;
  const hasAllExpectedLedgers =
    meta.mode === "two-step" ? Boolean(s1Ledger && s2Ledger) : Boolean(s2Ledger);
  const hasAnyLedger = Boolean(s1Ledger || s2Ledger);
  const s1In = s1Ledger?.totalInputTokens ?? meta.step1Usage?.input_tokens ?? 0;
  const s2In = s2Ledger?.totalInputTokens ?? meta.step2Usage?.input_tokens ?? 0;
  const totalIn = s1In + s2In;
  const totalUncached =
    (s1Ledger?.totalUncachedInputTokens ?? 0) + (s2Ledger?.totalUncachedInputTokens ?? 0);
  const totalApiCalls = (s1Ledger?.apiCallCount ?? 0) + (s2Ledger?.apiCallCount ?? 0);
  const totalSubagents = (s1Ledger?.subagentCount ?? 0) + (s2Ledger?.subagentCount ?? 0);

  const formatLedgerSegments = (led) =>
    (led?.windowSegments || [])
      .map((seg) => `${seg.startPct}% → ${seg.endPct}%`)
      .join(" ｜ 窗口重置 → ");

  let quotaNote = "";
  if (s1Ledger && s2Ledger && s1Ledger.primaryStartPct !== null && s2Ledger.primaryEndPct !== null) {
    const crossStepReset =
      (s1Ledger.limitId && s2Ledger.limitId && s1Ledger.limitId !== s2Ledger.limitId) ||
      (s1Ledger.lastResetsAt &&
        s2Ledger.firstResetsAt &&
        s2Ledger.firstResetsAt - s1Ledger.lastResetsAt > 600) ||
      s2Ledger.primaryStartPct < s1Ledger.primaryEndPct - 10;
    if (s1Ledger.windowResetMidStep || s2Ledger.windowResetMidStep || crossStepReset) {
      quotaNote = ` · 账号窗口读数 Step1 \`${formatLedgerSegments(
        s1Ledger
      )}\` / Step2 \`${formatLedgerSegments(s2Ledger)}\`（末轮结算待核）`;
    } else {
      // `s2Ledger.primaryStartPct` reflects exact server-settled quota after Step 1 completed!
      quotaNote = ` · 账号窗口读数 \`${s1Ledger.primaryStartPct}% → ${s2Ledger.primaryStartPct}%（Step1 结算后） → ${s2Ledger.primaryEndPct}%（末轮输出前读数，末轮结算待核）\``;
    }
  } else {
    const singleLed = s2Ledger || s1Ledger;
    if (singleLed && singleLed.primaryStartPct !== null && singleLed.primaryEndPct !== null) {
      quotaNote = singleLed.windowResetMidStep
        ? ` · 账号窗口读数 \`${formatLedgerSegments(singleLed)}\`（末轮结算待核）`
        : ` · 账号窗口读数 \`${singleLed.primaryStartPct}% → ${singleLed.primaryEndPct}%（末轮输出前读数，末轮结算待核）\``;
    }
  }

  const subagentBadge = !hasAnyLedger
    ? `${meta.agentsGuardState === "on" ? "允许派单" : "配置已禁用"}（日志未采到，子会话数未知）`
    : !hasAllExpectedLedgers
      ? `${meta.agentsGuardState === "on" ? "允许派单" : "配置已禁用"}（部分步骤缺日志，已观测 ${totalSubagents} 子会话）`
      : `${meta.agentsGuardState === "on" ? "允许派单" : "配置已确认禁用"} · 实测 ${totalSubagents} 子会话`;

  const purposeLines = [];
  const cpa = auditData.core_purpose_alignment;
  const preIntent = meta.intentAlignment || null;
  if (cpa || preIntent || meta.confirmedPurpose) {
    purposeLines.push("## 0. Codex 对本次核心目的与评审框架的理解（审前核验确认）", "");
    if (meta.confirmedPurpose) {
      purposeLines.push(
        `- **用户人工确认的核心目的**：${meta.confirmedPurpose.replace(/\r?\n+/g, " ")}`
      );
    }
    if (preIntent?.intent?.core_purpose_understanding) {
      purposeLines.push(
        `- **Codex 审前核心目的理解**：${preIntent.intent.core_purpose_understanding}`
      );
    } else if (cpa?.core_purpose_understanding) {
      purposeLines.push(
        `- **Codex 核心目的理解**：${cpa.core_purpose_understanding}`
      );
    }
    if (preIntent?.intent?.method_hypothesis_vs_true_goal) {
      purposeLines.push(
        `- **预设做法假设与真实目的剥离**：${preIntent.intent.method_hypothesis_vs_true_goal}`
      );
    }
    if (meta.steeringNote) {
      purposeLines.push(
        `- **主模型审前核验与纠偏说明**：已注入纠偏（${meta.steeringNote.replace(/\r?\n+/g, " ")}）`
      );
    } else if (preIntent) {
      purposeLines.push(`- **主模型审前核验状态**：\`核心目的理解与评审框架核验通过\``);
    }
    if (cpa?.draft_purpose_verdict) {
      purposeLines.push(`- **初稿与核心目的贴合度判定**：\`${cpa.draft_purpose_verdict}\``);
    }
    const fwList =
      Array.isArray(cpa?.active_review_framework) && cpa.active_review_framework.length > 0
        ? cpa.active_review_framework
        : Array.isArray(preIntent?.intent?.proposed_search_and_review_framework)
          ? preIntent.intent.proposed_search_and_review_framework
          : [];
    if (fwList.length > 0) {
      purposeLines.push(`- **本轮执行的核查与评审框架**：`);
      for (const item of fwList) {
        purposeLines.push(`  - ${item}`);
      }
    }
    purposeLines.push("");
  }

  const lines = [
    "# 先验综述独立补搜与核验报告（`GPT Astra` via `@openai/codex-sdk`）",
    "",
    `- **核验时间**：\`${meta.timestamp}\`（耗时：${timingNote}${
      totalApiCalls > 0 ? ` · 模型往返 \`${totalApiCalls}\` 轮` : ""
    }）`,
    `- **执行模式**：\`${meta.mode}\` · 阶段: \`${meta.phase || "full"}\`（${
      meta.mode === "two-step"
        ? "第一步不主动提供初稿并在独立临时目录补搜以减少锚定影响 → 第二步对照初稿与一手快照核验"
        : "单步对照初稿与一手快照核验"
    }）`,
    `- **模型与超时看门狗**：\`${meta.model}\` · Reasoning: \`${meta.reasoning}\` · 子代理状态: \`${subagentBadge}\` · WebSearch: \`${meta.webSearch}\`（${formatWatchdogSummary(meta.watchdog)}）`,
    `- **额度省流与真实账单**：\`${meta.cleanRoomMode || "clean_room"}\` · 随卷证据包 \`${
      evStats.explicitFilesLoaded
    }\` 份文件 + \`${evStats.matchedCleanFetchSnapshots}\` 条原站正文快照${
      (evStats.autoPrewarmedUrls || 0) > 0
        ? `（其中自动预热 \`${evStats.autoPrewarmedUrls}\` 条）`
        : ""
    }${
      (evStats.autoGitHubReposQueried || 0) > 0
        ? ` + \`${evStats.autoGitHubReposQueried}\` 个 GitHub 仓库 API 核验`
        : ""
    }${
      (evStats.verifiedLocalAssets || 0) > 0
        ? ` + \`${evStats.verifiedLocalAssets}\` 张本地截图溯源`
        : ""
    }${
      (evStats.matchedCleanFetchDiagnostics || 0) > 0
        ? `（另含 \`${evStats.matchedCleanFetchDiagnostics}\` 条抓取诊断）`
        : ""
    }（\`${evStats.bundleChars}\` 字符）${
      totalIn > 0
        ? ` · 本次增量总 Input \`${totalIn.toLocaleString()}\`${
            totalUncached > 0 ? `（未命中缓存 \`${totalUncached.toLocaleString()}\`）` : ""
          }`
        : ""
    }${quotaNote}`,
    `- **核查完成状态**：\`${covStatus}\``,
    `- **综述初稿**：\`${meta.surveyName}\``,
    `- **核验会话 Thread ID**：\`${meta.auditThreadId || "N/A"}\`（支持修订后 \`--resume\` 复核）`,
    "",
    "> ⚠️ **主模型合流四道防火墙 & 最终回复影响披露铁律**：① **硬事实必改**：对权威文档证实的参数写反、企业版付费墙漏看、网传无据报价，回源确认后立即修正；② **主线剪枝防跑题**：凡 `placement_decision` 非『同核心场域关键漏检->可入前两章主线并附详情』的跨界案例，严禁并入前两章主线冲散重点；③ **极简守门防和稀泥**：绝不因外部平台有多种接口就拆成多套实现路径并存维护，只要 1 套极简主方案走得通就果断维持减法结论；④ **防爬受阻免死**：列在『审阅端爬虫受阻』的页面不代表事实有误，主模型已核实过的结论直接保留；⑤ **回复必晒影响与偏差（好坏都说）**：在给用户的最终回复中，必须对照文末第 8 节『审前主模型初稿快照』，明确说明 Codex 评审是否改变了初稿结果与调研方向：具体哪里不一样、好的正向纠偏是什么、坏的影响或潜在方向偏差（如偏工程化/变重/压低新兴轻工具/重心偏移）是什么，以及哪些带偏意见已被挡回。",
    "",
    "---",
    "",
    ...purposeLines,
    "## 1. 综述实用度总评与核查覆盖范围",
    "",
    auditData.overall_verdict,
    "",
    `- **本次已完成核查对象**（${cov.checked_targets.length} 项）：${
      cov.checked_targets.length > 0 ? cov.checked_targets.join("；") : "无"
    }`,
    `- **审阅端抓取受阻项（403/防爬/登录墙，严禁据此误删初稿结论）**（${
      (cov.crawler_blocked_targets || []).length
    } 项）：${
      Array.isArray(cov.crawler_blocked_targets) && cov.crawler_blocked_targets.length > 0
        ? cov.crawler_blocked_targets.join("；")
        : "无"
    }`,
    `- **其他未完成或公开资料缺失项**（${cov.unchecked_or_failed_targets.length} 项）：${
      cov.unchecked_or_failed_targets.length > 0
        ? cov.unchecked_or_failed_targets.join("；")
        : "无"
    }`,
    "",
    ...renderBlindSectionLines(blindData),
  ];

  const vr = auditData.value_review;
  lines.push("## 3. 「对当前需求的价值判断」专项复核（单一极简方案优先）", "");
  if (!vr) {
    lines.push(emptySectionNotice(covStatus, "价值判断偏差", "价值判断专项复核"), "");
  } else {
    lines.push(
      `- **复核完成状态**：\`${vr.verification_status}\` · **审阅判定**：\`${vr.verdict}\``,
      `- **同场域现成与组合方案双向核查**：${vr.existing_option_check}`,
      `- **单一极简方案与维护成本把关**：${vr.simplicity_and_maintenance_check || "未提供"}`,
      `- **自建增量价值与止损线评估**：${vr.marginal_build_value_note}`,
      `- **对报告「价值判断」的具体建议**：${vr.recommended_adjustment}`,
      ""
    );
  }

  lines.push("## 4. 遗漏的同场域解决机制、产品内置功能或可迁移微交互", "");
  if ((meta.discardedOffSceneCount || 0) > 0) {
    lines.push(
      `> 🧹 程序已自动在归一化阶段过滤丢弃 \`${meta.discardedOffSceneCount}\` 条偏离核心场域或超额跨场域条目（已归档于 JSON \`discarded_off_scene_items\`），严禁重新写入报告正文。`,
      ""
    );
  }
  if (auditData.missed_routes_and_prior_art.length === 0) {
    lines.push(emptySectionNotice(covStatus, "明显遗漏的同场域解决机制或更近先例", "遗漏路线/先例"), "");
  } else {
    lines.push(
      "| 机制路线 / 先例 | 形态标签 | 唯一合入去向裁决 | 核查状态 | 来源链接 | 来源支持的事实 | 补充价值 |",
      "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |"
    );
    for (const m of auditData.missed_routes_and_prior_art) {
      lines.push(
        `| ${esc(m.mechanism_or_item)} | \`${esc(m.form_factor)}\` | \`${esc(
          m.placement_decision || "未标注"
        )}\` | \`${esc(m.verification_status)}\` | ${esc(m.source_url)} | ${esc(
          m.supported_claim
        )} | ${esc(m.why_valuable)} |`
      );
    }
    lines.push("");
  }

  lines.push("## 5. 主要候选「采用分级与运行条件」证据核验", "");
  if (auditData.adoption_reality_check.length === 0) {
    lines.push(emptySectionNotice(covStatus, "需额外核验的候选方案", "候选采用条件核验"), "");
  } else {
    lines.push(
      "| 候选方案 | 核查状态 | 建议采用分级 | 核对来源 | 来源支持的事实边界 | 适配与代价说明 |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |"
    );
    for (const c of auditData.adoption_reality_check) {
      lines.push(
        `| ${esc(c.candidate)} | \`${esc(c.verification_status)}\` | \`${esc(
          c.recommended_tier
        )}\` | ${esc(c.source_url)} | ${esc(c.supported_claim)} | ${esc(c.audit_note)} |`
      );
    }
    lines.push("");
  }

  lines.push("## 6. 成果证据与表述严谨性核查", "");
  if (auditData.evidence_and_rigor_issues.length === 0) {
    lines.push(emptySectionNotice(covStatus, "以热度代成果、文档冒充实测或路线划分不当问题", "严谨性问题"), "");
  } else {
    for (const f of auditData.evidence_and_rigor_issues) {
      lines.push(
        `- **[\`${f.issue_type}\`] ${f.claim_in_draft}**（核查依据：${f.source_or_basis}） → ${f.suggested_fix}`
      );
    }
    lines.push("");
  }

  lines.push("## 7. 补充的具体可迁移设计细节", "");
  if (auditData.concrete_borrowing_chains.length === 0) {
    lines.push(
      covStatus === "已完成核查"
        ? "- 本次核查无需额外新增借鉴链条。"
        : `- 未返回新增借鉴链条（当前核查状态：\`${covStatus}\`）。`
    );
  } else {
    auditData.concrete_borrowing_chains.forEach((b, idx) => lines.push(`${idx + 1}. ${b}`));
  }
  lines.push("");

  lines.push(...renderPreAuditBaselineLines(meta.preAuditDraftBaseline));

  return lines.join("\n");
}

function extractPreAuditDraftBaseline(surveyText) {
  const text = String(surveyText || "");
  const sha256 = crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
  const allLines = text.split(/\r?\n/);

  // 1. Top `[!IMPORTANT]` conclusion card
  const topConclusions = [];
  let inImportant = false;
  for (const ln of allLines) {
    if (!inImportant && /^>\s*\[!IMPORTANT\]/i.test(ln)) {
      inImportant = true;
      continue;
    }
    if (inImportant) {
      if (/^>\s*/.test(ln)) {
        const cleaned = ln.replace(/^>\s*/, "").trim();
        if (cleaned) topConclusions.push(cleaned);
        if (topConclusions.length >= 6) break;
      } else {
        break;
      }
    }
  }

  // 2. Section 2 route headings (`### 2.x ...` or H3 headings under `## 二、`)
  const routeHeadings = [];
  let inSec2 = false;
  for (const ln of allLines) {
    if (/^##\s+(?:二、|2[\.\s])/.test(ln)) {
      inSec2 = true;
      continue;
    }
    if (inSec2 && /^##\s+/.test(ln)) {
      inSec2 = false;
    }
    if (/^###\s+2\.\d+/.test(ln) || (inSec2 && /^###\s+/.test(ln))) {
      routeHeadings.push(ln.replace(/^###\s+/, "").trim());
      if (routeHeadings.length >= 12) break;
    }
  }

  // 3. Section 3.1 featured candidate rows
  const candidateRows = [];
  let inSec31 = false;
  let tableHeaderPassed = false;
  for (const ln of allLines) {
    if (/^###\s+3\.1\b/.test(ln)) {
      inSec31 = true;
      continue;
    }
    if (inSec31 && /^(?:###\s+|####\s+|##\s+)/.test(ln)) {
      break;
    }
    if (inSec31 && /^\s*\|/.test(ln)) {
      if (/^\s*\|\s*:?-{2,}/.test(ln)) {
        tableHeaderPassed = true;
        continue;
      }
      if (!tableHeaderPassed) continue;
      const cells = ln
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());
      if (cells.length >= 2 && cells[0]) {
        const tierCell = cells[3] || cells[cells.length - 2] || "";
        const noteCell = cells[cells.length - 1] || "";
        candidateRows.push(
          `${cells[0]}${tierCell ? ` (${tierCell})` : ""}${
            noteCell && noteCell !== tierCell ? ` — ${noteCell.slice(0, 60)}` : ""
          }`
        );
        if (candidateRows.length >= 8) break;
      }
    }
  }

  // 4. Value Judgment block (`#### 对当前需求的价值判断`)
  const valueLines = [];
  let inValue = false;
  for (const ln of allLines) {
    if (/^#{3,4}\s*.*对当前需求的价值判断/.test(ln) || /^#{3,4}\s*.*对我们的价值判断/.test(ln)) {
      inValue = true;
      continue;
    }
    if (inValue) {
      if (/^(?:#{2,4}\s+|---\s*$)/.test(ln)) break;
      const trimmed = ln.trim();
      if (trimmed) valueLines.push(trimmed);
      if (valueLines.join("\n").length >= 800) break;
    }
  }

  return {
    sha256,
    charCount: text.length,
    topConclusions,
    routeHeadings,
    candidateRows,
    valueJudgmentExcerpt: valueLines.join("\n").slice(0, 850),
  };
}

function renderPreAuditBaselineLines(baseline) {
  if (!baseline) return [];
  const out = [
    "## 8. 审前主模型初稿快照（供最终回复如实说明 Codex 正负影响与潜在偏差）",
    "",
    `> 📌 以下摘要在调用 Codex 前直接提取自初稿（SHA-256 前缀 \`${baseline.sha256}\` · 原长 \`${baseline.charCount}\` 字符）。主模型在修订 \`*-full-research.md\` 并向用户输出聊天回复时，**必须对照本节初稿原本方案与表述**，明确向用户说明：① Codex 是否实质改变了初稿结果或调研方向；② 具体哪里不同；③ **好坏两面都说透**（正向排雷/补漏 vs 坏的影响或潜在偏差风险，例如是否往偏开发工程方向拽、是否因公开文档少压低了轻巧新工具、是否分散了核心诉求重心，以及哪些带偏意见已被挡回）。`,
    "",
  ];
  if (Array.isArray(baseline.topConclusions) && baseline.topConclusions.length > 0) {
    out.push("- **审前初稿置顶结论**：");
    for (const item of baseline.topConclusions) {
      out.push(`  - ${item.replace(/^[-*]\s+/, "")}`);
    }
  }
  if (Array.isArray(baseline.routeHeadings) && baseline.routeHeadings.length > 0) {
    out.push(`- **审前初稿主要做法路线（${baseline.routeHeadings.length} 条）**：${baseline.routeHeadings.join(" ｜ ")}`);
  }
  if (Array.isArray(baseline.candidateRows) && baseline.candidateRows.length > 0) {
    out.push("- **审前初稿 3.1 重点推荐候选**：");
    for (const row of baseline.candidateRows) {
      out.push(`  - ${row}`);
    }
  }
  if (baseline.valueJudgmentExcerpt) {
    out.push(
      "- **审前初稿「对当前需求的价值判断」摘录**：",
      ...baseline.valueJudgmentExcerpt.split("\n").map((l) => `  > ${l}`)
    );
  }
  out.push("");
  return out;
}

function renderDegradedMarkdown(meta, reason, blindData) {
  const isParseOrRenderErr =
    meta.status === "failed_parse_or_render" || meta.status === "failed_stream_item_parse";
  const heading = isParseOrRenderErr
    ? "# ⚠️ Codex 核验流解析或脚本渲染异常"
    : "# ⚠️ Codex 独立审查未完整执行（服务异常或看门狗熔断）";
  const pt = meta.partialTelemetry;

  const lines = [
    heading,
    "",
    `- **状态**：\`${meta.status}\`（失败阶段：\`${meta.failedStage}\`）`,
    `- **时间**：\`${meta.timestamp}\``,
    `- **综述初稿**：\`${meta.surveyName}\``,
    `- **配置与看门狗**：\`${meta.model}\` · Reasoning: \`${meta.reasoning}\`（${formatWatchdogSummary(
      meta.watchdog
    )}）`,
    ...(meta.auditThreadId
      ? [`- **已捕获核验会话 Thread ID**：\`${meta.auditThreadId}\`（支持 \`--resume\` 续跑）`]
      : []),
    ...(pt
      ? [
          `- **中断前当前步进度**：已完成网页检索 \`${pt.webSearchCount ?? 0}\` 次 · 事件流 \`${
            pt.eventCount ?? 0
          }\` 条 · 最后活跃状态：\`${pt.lastEventSummary || "unknown"}\``,
        ]
      : []),
    `- **具体原因**：\`${String(reason).replace(/\r?\n+/g, " ").slice(0, 600).trim()}\``,
    "",
    "---",
    "",
    "## 主 Agent 处理说明",
    "",
    "1. **不再重复死循环重试审查脚本**，也不阻塞当前任务交付；",
    "2. 若下方保留了已完成的第一步盲搜线索，可按需参考并核实一手来源；否则直接向用户交付主模型已核实完成的《产品经理速读版》与《完整研究版》；",
    "3. **必须在回复用户时明确说明**：本次 Codex 独立审查未完整完成（附上上述失败阶段与具体原因），并如实交代是否参考了下方第一步盲搜线索、是否对主模型初稿结果或调研方向产生了任何影响（若完全保持主模型初稿结论则直说未受影响）。",
    "",
  ];

  if (blindData) {
    lines.push(
      "---",
      "",
      "> ℹ️ 以下为失败前已成功完成并保留的【第一步无初稿独立补搜】结果：",
      "",
      ...renderBlindSectionLines(blindData)
    );
  }

  return lines.join("\n");
}

function parseArgs(argv) {
  const opts = {
    phase: "full",
    confirmedPurpose: null,
    intentFile: null,
    intentEffort: null,
    steeringNote: null,
    idea: null,
    constraints: null,
    sceneHypothesis: null,
    survey: null,
    evidence: [],
    output: null,
    jsonOutput: null,
    mode: "two-step",
    model: null,
    reasoning: null,
    webSearch: "live",
    serviceTier: "standard",
    enableSubagents: false,
    inheritUserConfig: false,
    startupTimeoutMs: DEFAULT_STARTUP_TIMEOUT_MS,
    idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
    maxWallTimeoutMs: DEFAULT_MAX_WALL_TIMEOUT_MS,
    resume: null,
    printResolvedModel: false,
    checkEnv: false,
    dryRunEvidence: false,
    noAutoReset: false,
    noAutoPrewarm: false,
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--print-resolved-model") opts.printResolvedModel = true;
    else if (a === "--check-env") opts.checkEnv = true;
    else if (a === "--dry-run-evidence") opts.dryRunEvidence = true;
    else if (a === "--enable-subagents") opts.enableSubagents = true;
    else if (a === "--inherit-user-config") opts.inheritUserConfig = true;
    else if (a === "--no-auto-reset") opts.noAutoReset = true;
    else if (a === "--no-auto-prewarm") opts.noAutoPrewarm = true;
    else if (a === "--phase") opts.phase = String(argv[++i] || "full").toLowerCase().trim();
    else if (a === "--confirmed-purpose") opts.confirmedPurpose = argv[++i];
    else if (a === "--intent-file") opts.intentFile = argv[++i];
    else if (a === "--intent-effort") opts.intentEffort = argv[++i];
    else if (a === "--steering-note") opts.steeringNote = argv[++i];
    else if (a === "--idea") opts.idea = argv[++i];
    else if (a === "--constraints") opts.constraints = argv[++i];
    else if (a === "--scene-hypothesis") opts.sceneHypothesis = argv[++i];
    else if (a === "--survey") opts.survey = argv[++i];
    else if (a === "--evidence") opts.evidence.push(argv[++i]);
    else if (a === "--output") opts.output = argv[++i];
    else if (a === "--json-output") opts.jsonOutput = argv[++i];
    else if (a === "--mode") opts.mode = argv[++i];
    else if (a === "--model") opts.model = argv[++i];
    else if (a === "--reasoning-effort") opts.reasoning = argv[++i];
    else if (a === "--web-search") opts.webSearch = argv[++i];
    else if (a === "--service-tier") opts.serviceTier = String(argv[++i] || "standard").toLowerCase().trim();
    else if (a === "--startup-timeout-ms") {
      opts.startupTimeoutMs = parseNonNegativeInt(argv[++i], DEFAULT_STARTUP_TIMEOUT_MS);
    } else if (a === "--idle-timeout-ms") {
      opts.idleTimeoutMs = parseNonNegativeInt(argv[++i], DEFAULT_IDLE_TIMEOUT_MS);
    } else if (a === "--max-timeout-ms" || a === "--timeout-ms") {
      opts.maxWallTimeoutMs = parseNonNegativeInt(argv[++i], DEFAULT_MAX_WALL_TIMEOUT_MS);
    } else if (a === "--resume") opts.resume = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

function printHelp() {
  const autoInfo = resolveLatestAstraModel();
  console.log(`Usage: node verify_survey_sdk.mjs --idea "<user idea>" --survey <draft.md> --output <audit.md> [options]

Options:
  --phase <intent-check|execute|full> Two-phase handshake: 'intent-check' outputs Codex's core-purpose & framework
                                    understanding first (no --survey needed); 'execute' runs full blind scout + audit
                                    after primary-model check; 'full' runs single-shot (default: full)
  --confirmed-purpose <text|file>   User-confirmed core purpose, boundary & decision criteria from Step 0 confirmation
  --intent-file <path>              Path to *.intent.json produced by '--phase intent-check' (defaults to <output>.intent.json)
  --intent-effort <level>           Reasoning effort for '--phase intent-check' preflight turn (default: high)
  --steering-note <text|file>       Optional primary-model framework correction injected into 'execute' or 'intent-check'
  --idea <text_or_file>             User's original inspiration/requirement text or file path (required)
  --constraints <text_or_file>      Optional user-stated hard redlines (or labeled 【用户原话硬约束】+【主模型暂定场域假设】)
  --scene-hypothesis <text_or_file> Optional primary-model tentative arena/exclusion hypothesis (challengeable by blind scout)
  --survey <path>                   Path to the draft Landscape Survey Markdown file (required)
  --evidence <file_or_dir>          Repeatable: attach gh_scout JSON or primary notes (also auto-harvests clean_fetch cache)
  --output <path>                   Path to write the Markdown audit report (required)
  --json-output <path>              Optional path for structured JSON output (defaults to <output>.json)
  --mode <mode>                     two-step (default: Step 1 blind scout + Step 2 cross-audit) | audit-only
  --model <name>                    Model override (default: auto-detect latest Astra -> currently ${autoInfo.model})
  --reasoning-effort <level>        low | medium | high | xhigh | max | ultra | persistent (default: ${autoInfo.maxReasoningEffort})
  --enable-subagents                Opt-in to multi-agent swarm delegation (default: off via [agents].enabled=false to prevent 4-8x quota burn)
  --web-search <mode>               disabled | cached | live (default: live)
  --service-tier <tier>             standard (default: avoids 2x priority burn) | flex | priority
  --no-auto-prewarm                 Skip automatic clean_fetch pre-warming for missing cited public URLs
  --no-auto-reset                   Skip automatic 5h/weekly quota wait-or-guard check before steps
  --dry-run-evidence                Build local evidence bundle (snapshots + GitHub API + asset check + quota check) for --survey and exit
  --inherit-user-config             Load full ~/.codex/config.toml plugins/MCPs instead of clean-room CODEX_HOME
  --startup-timeout-ms <ms>         Max wait for initial Codex session handshake per step (default: 90000 = 90s)
  --idle-timeout-ms <ms>            Sliding inactivity timeout reset on every streamed event (default: 1200000 = 20m)
  --max-timeout-ms, --timeout-ms    Per-step hard wall-clock safety cap; 0 = unlimited (default: 5400000 = 90m)
  --resume <thread_id>              Resume prior Step-2 audit thread to verify revised survey
  --print-resolved-model            Print auto-detected model, effort & watchdog settings JSON and exit
  --check-env                       Verify SDK loading, model cache & auth status JSON without token usage
  -h, --help                        Show this help message`);
}

function checkCodexAuthStatus(codexBin = "codex") {
  const baseHome = getBaseCodexHome();
  const authMode = detectCodexAuthMode(baseHome);
  try {
    const out = execFileSync(codexBin, ["login", "status"], {
      encoding: "utf8",
      env: { ...process.env, CODEX_HOME: baseHome },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    }).trim();
    const lower = out.toLowerCase();
    if (lower.includes("not logged in") || lower.includes("unauthenticated")) {
      return { authenticated: false, authMode, detail: out };
    }
    return { authenticated: true, authMode, detail: out || "codex login status ok" };
  } catch {
    const authFile = path.join(baseHome, "auth.json");
    if (fs.existsSync(authFile)) {
      return { authenticated: true, authMode, detail: `${authFile} exists` };
    }
    if (process.env.OPENAI_API_KEY) {
      return { authenticated: true, authMode: "api_key", detail: "OPENAI_API_KEY set" };
    }
    return {
      authenticated: false,
      authMode: "none",
      detail: "未检测到登录态（请安装 `@openai/codex` CLI 并运行 `codex login`，或配置 OPENAI_API_KEY）",
    };
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }
  const resolvedAstra = resolveLatestAstraModel(opts.model);
  const effectiveModel = resolvedAstra.model;
  if (Array.isArray(resolvedAstra.unknownEfforts) && resolvedAstra.unknownEfforts.length > 0) {
    process.stderr.write(
      `[model-cache] 检测到未知新推理档位 (${resolvedAstra.unknownEfforts.join(
        ", "
      )})，默认保守选用已知最高单模档 \`${resolvedAstra.maxReasoningEffort}\`。\n`
    );
  }
  let requestedEffort =
    opts.reasoning && opts.reasoning !== "auto"
      ? opts.reasoning.toLowerCase().trim()
      : resolvedAstra.maxReasoningEffort;
  const delegatingSet = new Set(resolvedAstra.delegatingEfforts || ["ultra"]);
  if (delegatingSet.has(requestedEffort) && !opts.enableSubagents) {
    // Always protect single-session runs unless `--enable-subagents` was explicitly passed
    // (even when `--inherit-user-config` is used to load user MCPs/plugins).
    process.stderr.write(
      `[clean-room] 已默认禁用多子代理裂变，自动将派单档位 \`${requestedEffort}\` 映射为真单模最高推理档 \`${resolvedAstra.maxReasoningEffort}\`（如需开启多子代理并发请显式传 \`--enable-subagents\`）。\n`
    );
    requestedEffort = resolvedAstra.maxReasoningEffort;
  }
  const effectiveReasoning = requestedEffort;

  const watchdog = {
    startupTimeoutMs: opts.startupTimeoutMs,
    idleTimeoutMs: opts.idleTimeoutMs,
    maxWallTimeoutMs: opts.maxWallTimeoutMs,
  };

  if (opts.checkEnv) {
    let sdkLoadable = false;
    let sdkError = null;
    let resolvedBin = "codex";
    try {
      const mod = await loadCodexSdk();
      sdkLoadable = Boolean(mod && mod.Codex);
      if (mod?.Codex) resolvedBin = resolveCodexBinaryPath(mod.Codex);
    } catch (err) {
      sdkError = err?.message || String(err);
    }
    const auth = checkCodexAuthStatus(resolvedBin);
    console.log(
      JSON.stringify(
        {
          node_version: process.version,
          sdk_loadable: sdkLoadable,
          sdk_error: sdkError,
          codex_binary: resolvedBin,
          auth_confirmed: auth.authenticated,
          auth_mode: auth.authMode,
          auth_detail: auth.detail,
          selected_model: effectiveModel,
          selected_reasoning_effort: effectiveReasoning,
          model_source: resolvedAstra.source,
        },
        null,
        2
      )
    );
    process.exit(sdkLoadable && auth.authenticated ? 0 : 1);
  }

  if (opts.printResolvedModel) {
    console.log(
      JSON.stringify(
        {
          selected_model: effectiveModel,
          selected_reasoning_effort: effectiveReasoning,
          per_step_watchdog: watchdog,
          explicit_overrides: {
            model: opts.model || null,
            reasoning_effort: opts.reasoning || null,
          },
          auto_detected: resolvedAstra,
        },
        null,
        2
      )
    );
    return;
  }

  if (opts.dryRunEvidence) {
    if (!opts.survey) {
      console.error("Error: --dry-run-evidence requires --survey <path>");
      process.exit(2);
    }
    const drySurveyPath = path.resolve(opts.survey);
    if (!fs.existsSync(drySurveyPath)) {
      console.error(`Error: Survey file not found: ${drySurveyPath}`);
      process.exit(2);
    }
    const drySurveyText = fs.readFileSync(drySurveyPath, "utf8");
    const dryBaseline = extractPreAuditDraftBaseline(drySurveyText);
    const { bundleText: dryBundleText, stats: dryStats } = buildEvidenceBundle({
      surveyText: drySurveyText,
      surveyDir: path.dirname(drySurveyPath),
      explicitEvidencePaths: opts.evidence,
      autoPrewarm: !opts.noAutoPrewarm && opts.webSearch !== "disabled",
    });
    const { Codex: DryCodex } = await loadCodexSdk();
    const dryBin = resolveCodexBinaryPath(DryCodex);
    const readRes = await callCodexAppServerMethod({
      codexBin: dryBin,
      baseCodexHome: getBaseCodexHome(),
      reuseCleanHome: false,
      method: "account/rateLimits/read",
      params: {},
    });
    const quotaSnap = readRes.ok && readRes.result ? parseWeeklyQuotaSnapshot(readRes.result) : null;
    const quotaDec = evaluateWeeklyQuotaDecision(quotaSnap, { allowAutoReset: !opts.noAutoReset });
    console.log(
      JSON.stringify(
        {
          survey: drySurveyPath,
          codexBinary: dryBin,
          evidenceStats: dryStats,
          quotaProbeOk: readRes.ok,
          quotaSnapshot: quotaSnap,
          quotaDecision: quotaDec,
          preAuditDraftBaseline: {
            sha256: dryBaseline.sha256,
            charCount: dryBaseline.charCount,
            topConclusionsCount: dryBaseline.topConclusions.length,
            routeHeadingsCount: dryBaseline.routeHeadings.length,
            candidateRowsCount: dryBaseline.candidateRows.length,
          },
          bundlePreview: dryBundleText.slice(0, 1800),
        },
        null,
        2
      )
    );
    return;
  }

  if (!["intent-check", "execute", "full"].includes(opts.phase)) {
    console.error(`Error: Invalid --phase '${opts.phase}' (expected intent-check | execute | full)`);
    process.exit(2);
  }

  const confirmedPurposeArg = resolveTextOrFileArg(opts.confirmedPurpose);
  const steeringNoteText = resolveTextOrFileArg(opts.steeringNote);

  if (opts.phase === "intent-check") {
    if (!opts.idea || !opts.output) {
      console.error("Error: --phase intent-check requires --idea <text_or_file> and --output <audit.md>");
      process.exit(2);
    }
    const ideaTextOnly = resolveTextOrFileArg(opts.idea);
    const constraintsOnly = resolveTextOrFileArg(opts.constraints);
    const sceneHypOnly = resolveTextOrFileArg(opts.sceneHypothesis);
    const outPathOnly = path.resolve(opts.output);
    const intentJsonOut = path.resolve(
      opts.intentFile || outPathOnly.replace(/(\.md)?$/, ".intent.json")
    );
    const intentMdOut = outPathOnly.replace(/(\.md)?$/, ".intent.md");
    fs.mkdirSync(path.dirname(outPathOnly), { recursive: true });
    fs.mkdirSync(path.dirname(intentJsonOut), { recursive: true });

    const { Codex: IntentCodexClass } = await loadCodexSdk();
    const intentBin = resolveCodexBinaryPath(IntentCodexClass);
    const intentCleanRoom = createCleanRoomCodexEnv({
      codexBin: intentBin,
      serviceTier: opts.serviceTier,
      enableSubagents: opts.enableSubagents,
      disableShellTool: true,
      lightweightSubagentModel: resolvedAstra.lightweightSubagentModel,
      inheritUserConfig: opts.inheritUserConfig,
      linkSessionHistory: false,
    });
    const intentTempDir = fs.mkdtempSync(path.join(os.tmpdir(), "idea-intent-check-"));
    const tIntentStart = Date.now();
    try {
      if (!opts.enableSubagents && intentCleanRoom.configRejectedError) {
        throw new Error(
          `[CONFIG_GUARD_FAILED] 审前理解预检净室配置被当前 Codex CLI (${intentCleanRoom.codexVersion}) 拒绝：${intentCleanRoom.configRejectedError}`
        );
      }
      const preQuota = await ensureCodexWeeklyQuotaReady({
        codexBin: intentBin,
        baseCodexHome: intentCleanRoom.baseCodexHome,
        cleanCodexHome: intentCleanRoom.cleanCodexHome,
        reuseCleanHome: !opts.inheritUserConfig,
        allowAutoReset: !opts.noAutoReset,
        quotaTracker: { consumedCount: 0, events: [], lastSnapshot: null },
        phaseLabel: "intent_preflight",
      });
      if (!preQuota.allowRun) {
        throw new QuotaPolicySkipError(
          preQuota.reason || "Codex 配额保护策略跳过本次审前理解预检",
          preQuota.status,
          preQuota.snapshot
        );
      }

      const intentInitOpts = {
        ...(intentCleanRoom.env ? { env: intentCleanRoom.env } : {}),
        ...(intentBin && intentBin !== "codex" && fs.existsSync(intentBin)
          ? { codexPathOverride: intentBin }
          : {}),
      };
      const intentCodex = new IntentCodexClass(
        Object.keys(intentInitOpts).length > 0 ? intentInitOpts : undefined
      );
      installSafeJsonlStreamGuard(intentCodex, "idea-intent-jsonl");

      let intentEffort =
        opts.intentEffort && opts.intentEffort !== "auto"
          ? opts.intentEffort.toLowerCase().trim()
          : "high";
      if ((EFFORT_RANK[effectiveReasoning] || 6) < (EFFORT_RANK[intentEffort] || 4)) {
        intentEffort = effectiveReasoning;
      }

      const intentRes = await runTurnWithEffortFallback(
        intentCodex,
        {
          sandboxMode: "read-only",
          skipGitRepoCheck: true,
          approvalPolicy: "never",
          workingDirectory: intentTempDir,
          modelReasoningEffort: intentEffort,
          webSearchMode: "disabled",
          ...(effectiveModel ? { model: effectiveModel } : {}),
        },
        null,
        buildIntentAlignmentPrompt({
          ideaText: ideaTextOnly,
          confirmedPurposeText: confirmedPurposeArg,
          constraintsText: constraintsOnly,
          sceneHypothesisText: sceneHypOnly,
          steeringNoteText,
          enableSubagents: opts.enableSubagents,
        }),
        INTENT_ALIGNMENT_SCHEMA,
        watchdog,
        "step0-intent",
        !opts.intentEffort || opts.intentEffort === "auto",
        resolvedAstra.supportedEfforts
      );

      if (!intentRes.turn.finalResponse || !intentRes.turn.finalResponse.trim()) {
        throw new Error("审前核心目的理解预检回合完成但返回内容为空");
      }
      const intentParsed = JSON.parse(intentRes.turn.finalResponse);
      const elapsedMs = Date.now() - tIntentStart;
      const intentLedger = inspectStepRolloutLedger(
        [intentCleanRoom.cleanCodexHome],
        intentRes.thread.id,
        tIntentStart
      );
      const intentMeta = {
        phase: "intent-check",
        status: "awaiting_primary_model_approval",
        timestamp: new Date().toISOString(),
        elapsedMs,
        confirmedPurpose: confirmedPurposeArg || null,
        steeringNote: steeringNoteText || null,
        constraints: constraintsOnly || null,
        sceneHypothesis: sceneHypOnly || null,
        model: effectiveModel || "default",
        reasoning: intentRes.usedEffort,
        threadId: intentRes.thread.id,
        telemetry: intentRes.turn.telemetry,
        ledger: intentLedger,
        usage: intentRes.turn.usage || null,
      };
      const payload = { meta: intentMeta, intent: intentParsed };
      fs.writeFileSync(intentJsonOut, JSON.stringify(payload, null, 2) + "\n", "utf8");
      fs.writeFileSync(intentMdOut, renderIntentAlignmentMarkdown(intentParsed, intentMeta), "utf8");
      console.log(`Survey Intent Alignment Markdown saved to: ${intentMdOut}`);
      console.log(`Survey Intent Alignment JSON saved to:     ${intentJsonOut}`);
      console.log(
        `Model & Effort: ${intentMeta.model} (${intentMeta.reasoning}) · ${(elapsedMs / 1000).toFixed(1)}s`
      );
      console.log(`Intent Thread ID: ${intentMeta.threadId}`);
      return;
    } finally {
      fs.rmSync(intentTempDir, { recursive: true, force: true });
      intentCleanRoom.cleanup();
    }
  }

  if (!opts.idea || !opts.survey || !opts.output) {
    printHelp();
    process.exit(2);
  }

  const surveyPath = path.resolve(opts.survey);
  if (!fs.existsSync(surveyPath)) {
    console.error(`Error: Survey file not found: ${surveyPath}`);
    process.exit(2);
  }

  const ideaText = fs.existsSync(opts.idea)
    ? fs.readFileSync(path.resolve(opts.idea), "utf8")
    : opts.idea;
  let constraintsText = opts.constraints
    ? fs.existsSync(opts.constraints)
      ? fs.readFileSync(path.resolve(opts.constraints), "utf8")
      : opts.constraints
    : "";
  let sceneHypothesisText = opts.sceneHypothesis
    ? fs.existsSync(opts.sceneHypothesis)
      ? fs.readFileSync(path.resolve(opts.sceneHypothesis), "utf8")
      : opts.sceneHypothesis
    : "";
  let constraintsSource = opts.constraints || opts.sceneHypothesis ? "cli_explicit" : "none";
  const surveyText = fs.readFileSync(surveyPath, "utf8");

  const outputPath = path.resolve(opts.output);
  const jsonPath = path.resolve(
    opts.jsonOutput || outputPath.replace(/(\.md)?$/, ".json")
  );
  const defaultIntentJson = outputPath.replace(/(\.md)?$/, ".intent.json");
  const intentJsonPath = path.resolve(opts.intentFile || defaultIntentJson);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });

  let loadedIntentRecord = null;
  if ((opts.phase === "execute" || opts.intentFile) && fs.existsSync(intentJsonPath)) {
    try {
      loadedIntentRecord = JSON.parse(fs.readFileSync(intentJsonPath, "utf8"));
    } catch (e) {
      console.error(`Warning: Could not parse intent file ${intentJsonPath}: ${e.message}`);
    }
  }
  const effectiveConfirmedPurpose =
    confirmedPurposeArg || loadedIntentRecord?.meta?.confirmedPurpose || "";
  const approvedPurposeBlock = buildApprovedPurposeBlock(
    effectiveConfirmedPurpose,
    loadedIntentRecord,
    steeringNoteText
  );

  const effectiveMode = opts.resume ? "audit-only" : opts.mode;

  let blindParsed = null;
  let blindThreadId = null;
  let priorHistory = [];
  let preAuditDraftBaseline = extractPreAuditDraftBaseline(surveyText);
  if (opts.resume && fs.existsSync(jsonPath)) {
    try {
      const prevObj = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      const prevAuditTid = prevObj?.meta?.auditThreadId || prevObj?.meta?.resumedFromThreadId;
      if (!prevAuditTid || prevAuditTid === opts.resume) {
        if (prevObj?.meta?.preAuditDraftBaseline) {
          preAuditDraftBaseline = prevObj.meta.preAuditDraftBaseline;
        }
        if (prevObj?.blind_scout) {
          blindParsed = prevObj.blind_scout;
          blindThreadId = prevObj?.meta?.blindThreadId || null;
        }
        if (!constraintsText && prevObj?.meta?.constraints) {
          constraintsText = prevObj.meta.constraints;
          constraintsSource = "recovered_from_prior_json";
        }
        if (!sceneHypothesisText && prevObj?.meta?.sceneHypothesis) {
          sceneHypothesisText = prevObj.meta.sceneHypothesis;
        }
        if (Array.isArray(prevObj?.prior_audits)) {
          priorHistory = [...prevObj.prior_audits];
        }
        if (prevObj?.cross_audit) {
          priorHistory.push({
            timestamp: prevObj?.meta?.timestamp || null,
            auditThreadId: prevObj?.meta?.auditThreadId || opts.resume,
            cross_audit: prevObj.cross_audit,
          });
        }
      }
    } catch {
      // Ignore unreadable prior archive
    }
  }

  const { bundleText: evidenceBundleText, stats: evidenceStats } = buildEvidenceBundle({
    surveyText,
    surveyDir: path.dirname(surveyPath),
    explicitEvidencePaths: opts.evidence,
    autoPrewarm: !opts.noAutoPrewarm && opts.webSearch !== "disabled",
  });

  const { Codex } = await loadCodexSdk();
  const sdkCodexBin = resolveCodexBinaryPath(Codex);
  const quotaTracker = { consumedCount: 0, events: [], lastSnapshot: null };

  const cleanRoom = createCleanRoomCodexEnv({
    codexBin: sdkCodexBin,
    serviceTier: opts.serviceTier,
    enableSubagents: opts.enableSubagents,
    disableShellTool: true,
    lightweightSubagentModel: resolvedAstra.lightweightSubagentModel,
    inheritUserConfig: opts.inheritUserConfig,
  });
  let blindCleanRoom = null;

  let usedEffort = effectiveReasoning;
  let activeAuditThreadId = opts.resume || null;
  let step1ElapsedMs = 0;
  let step2ElapsedMs = 0;
  let step1Telemetry = null;
  let step2Telemetry = null;
  let step1Usage = null;
  let step2Usage = null;
  let step1Ledger = null;
  let step2Ledger = null;
  let t1StartedMs = 0;
  let t2StartedMs = 0;
  let currentStage = "sdk_init";

  const ledgerHomes = [cleanRoom.baseCodexHome, cleanRoom.cleanCodexHome].filter(Boolean);
  let rawJsonAlreadySaved = false;

  try {
    if (!opts.enableSubagents && cleanRoom.configRejectedError) {
      throw new Error(
        `[CONFIG_GUARD_FAILED] 当前 Codex CLI (${cleanRoom.codexVersion}) 拒绝了禁用子代理配置，为防后台裂变烧穿额度已中止运行：${cleanRoom.configRejectedError}`
      );
    }

    const preflightQuota = await ensureCodexWeeklyQuotaReady({
      codexBin: sdkCodexBin,
      baseCodexHome: cleanRoom.baseCodexHome,
      cleanCodexHome: cleanRoom.cleanCodexHome,
      reuseCleanHome: !opts.inheritUserConfig,
      allowAutoReset: !opts.noAutoReset,
      quotaTracker,
      phaseLabel: "preflight",
    });
    if (!preflightQuota.allowRun) {
      throw new QuotaPolicySkipError(
        preflightQuota.reason || "Codex 配额保护策略跳过本次执行",
        preflightQuota.status,
        preflightQuota.snapshot
      );
    }

    const codexInitOpts = {
      ...(cleanRoom.env ? { env: cleanRoom.env } : {}),
      ...(sdkCodexBin && sdkCodexBin !== "codex" && fs.existsSync(sdkCodexBin)
        ? { codexPathOverride: sdkCodexBin }
        : {}),
    };
    const codex = new Codex(Object.keys(codexInitOpts).length > 0 ? codexInitOpts : undefined);
    installSafeJsonlStreamGuard(codex, "idea-landscape-jsonl");

    const baseThreadOptions = {
      sandboxMode: "read-only",
      skipGitRepoCheck: true,
      approvalPolicy: "never",
      modelReasoningEffort: effectiveReasoning,
      webSearchMode: opts.webSearch,
      ...(effectiveModel ? { model: effectiveModel } : {}),
    };

    const allowEffortFallback = !opts.reasoning || opts.reasoning === "auto";

    if (effectiveMode === "two-step") {
      currentStage = "step1_blind_scout_service";
      t1StartedMs = Date.now();
      blindCleanRoom = createCleanRoomCodexEnv({
        codexBin: sdkCodexBin,
        serviceTier: opts.serviceTier,
        enableSubagents: opts.enableSubagents,
        disableShellTool: true,
        lightweightSubagentModel: resolvedAstra.lightweightSubagentModel,
        inheritUserConfig: opts.inheritUserConfig,
        linkSessionHistory: false,
      });
      if (!opts.enableSubagents && blindCleanRoom.configRejectedError) {
        throw new Error(
          `[CONFIG_GUARD_FAILED] Step 1 盲搜净室配置被当前 Codex CLI (${blindCleanRoom.codexVersion}) 拒绝：${blindCleanRoom.configRejectedError}`
        );
      }
      const blindInitOpts = {
        ...(blindCleanRoom.env ? { env: blindCleanRoom.env } : {}),
        ...(sdkCodexBin && sdkCodexBin !== "codex" && fs.existsSync(sdkCodexBin)
          ? { codexPathOverride: sdkCodexBin }
          : {}),
      };
      const blindCodex = new Codex(
        Object.keys(blindInitOpts).length > 0 ? blindInitOpts : undefined
      );
      installSafeJsonlStreamGuard(blindCodex, "idea-blind-jsonl");

      const blindTempDir = fs.mkdtempSync(path.join(os.tmpdir(), "idea-blind-scout-"));
      try {
        const blindRes = await runTurnWithEffortFallback(
          blindCodex,
          { ...baseThreadOptions, workingDirectory: blindTempDir },
          null,
          buildBlindScoutPrompt(
            ideaText,
            constraintsText,
            opts.enableSubagents,
            sceneHypothesisText,
            approvedPurposeBlock
          ),
          BLIND_SCOUT_SCHEMA,
          watchdog,
          "step1-scout",
          allowEffortFallback,
          resolvedAstra.supportedEfforts
        );
        step1ElapsedMs = Date.now() - t1StartedMs;
        step1Telemetry = blindRes.turn.telemetry;
        step1Usage = blindRes.turn.usage || null;
        blindThreadId = blindRes.thread.id;
        step1Ledger = inspectStepRolloutLedger(
          [blindCleanRoom.cleanCodexHome],
          blindThreadId,
          t1StartedMs
        );
        currentStage = "step1_parse";
        if (!blindRes.turn.finalResponse || !blindRes.turn.finalResponse.trim()) {
          throw new Error("Step 1 盲搜回合完成但返回内容为空");
        }
        blindParsed = JSON.parse(blindRes.turn.finalResponse);
        usedEffort = blindRes.usedEffort;
        if (!opts.enableSubagents && (step1Ledger?.subagentCount ?? 0) > 0) {
          throw new Error(
            `[SUBAGENT_LEAK_ABORT] Step 1 检测到 ${step1Ledger.subagentCount} 个意外子会话（configProfile=${blindCleanRoom.configProfile}），为防止烧穿额度已保留 Step 1 结果并中止 Step 2`
          );
        }
      } finally {
        fs.rmSync(blindTempDir, { recursive: true, force: true });
      }

      // Check post-Step-1 quota headroom before starting Step 2 so we never crash mid-Step-2
      // when a 5h Plus window is already near 100% (preserving Step 1 blind-scout results cleanly).
      const midQuota = await ensureCodexWeeklyQuotaReady({
        codexBin: sdkCodexBin,
        baseCodexHome: cleanRoom.baseCodexHome,
        cleanCodexHome: cleanRoom.cleanCodexHome,
        reuseCleanHome: !opts.inheritUserConfig,
        allowAutoReset: !opts.noAutoReset,
        quotaTracker,
        phaseLabel: "pre_step2",
      });
      if (!midQuota.allowRun) {
        throw new QuotaPolicySkipError(
          `Step 1 盲搜已完成并保留，Step 2 因配额保护暂停：${midQuota.reason}`,
          midQuota.status,
          midQuota.snapshot
        );
      }
      if (
        step1Ledger &&
        typeof step1Ledger.primaryStartPct === "number" &&
        typeof step1Ledger.primaryEndPct === "number"
      ) {
        const s1Delta = Math.max(0, step1Ledger.primaryEndPct - step1Ledger.primaryStartPct);
        const s2SnapPct = midQuota.snapshot?.shortWin?.usedPercent ?? step1Ledger.primaryEndPct;
        const remaining5h = 100 - s2SnapPct;
        if (s1Delta >= 8 && remaining5h < Math.max(8, Math.round(s1Delta * 0.85))) {
          throw new QuotaPolicySkipError(
            `Step 1 盲搜已完成（消耗 5 小时窗口约 ${s1Delta}%），当前 5 小时窗口已用 ${s2SnapPct}%、仅剩 ${remaining5h}%，不足以完整跑完 Step 2，已保留 Step 1 结果提前收尾（距窗口恢复约 ${
              midQuota.snapshot?.shortRemainingHuman || "数小时"
            }）。`,
            "skip_step2_insufficient_5h_headroom",
            midQuota.snapshot
          );
        }
      }
    }

    currentStage = "step2_cross_audit_service";
    t2StartedMs = Date.now();
    const auditTempDir = fs.mkdtempSync(path.join(os.tmpdir(), "idea-cross-audit-"));
    let auditRes;
    try {
      auditRes = await runTurnWithEffortFallback(
        codex,
        {
          ...baseThreadOptions,
          workingDirectory: auditTempDir,
          modelReasoningEffort: usedEffort,
        },
        opts.resume,
        buildCrossAuditPrompt(
          ideaText,
          constraintsText,
          blindParsed,
          surveyText,
          Boolean(opts.resume),
          evidenceBundleText,
          opts.enableSubagents,
          sceneHypothesisText,
          approvedPurposeBlock
        ),
        CROSS_AUDIT_SCHEMA,
        watchdog,
        "step2-audit",
        allowEffortFallback,
        resolvedAstra.supportedEfforts
      );
    } finally {
      fs.rmSync(auditTempDir, { recursive: true, force: true });
    }
    step2ElapsedMs = Date.now() - t2StartedMs;
    step2Telemetry = auditRes.turn.telemetry;
    step2Usage = auditRes.turn.usage || null;
    activeAuditThreadId = auditRes.thread.id || activeAuditThreadId;
    step2Ledger = inspectStepRolloutLedger(ledgerHomes, activeAuditThreadId, t2StartedMs);
    if (!opts.enableSubagents && (step2Ledger?.subagentCount ?? 0) > 0) {
      process.stderr.write(
        `⚠️ [SUBAGENT_LEAK_DETECTED] Step 2 检测到 ${step2Ledger.subagentCount} 个意外子会话（configProfile=${cleanRoom.configProfile}）。\n`
      );
    }

    currentStage = "step2_parse_and_render";
    if (!auditRes.turn.finalResponse || !auditRes.turn.finalResponse.trim()) {
      throw new Error("Step 2 核验回合完成但返回内容为空");
    }
    const rawAuditParsed = JSON.parse(auditRes.turn.finalResponse);
    const {
      normalized: auditParsed,
      discardedCount,
      discardedItems,
    } = normalizeAuditData(rawAuditParsed);

    const meta = {
      phase: opts.phase,
      status: "completed",
      degraded: false,
      timestamp: new Date().toISOString(),
      mode: effectiveMode,
      surveyName: path.basename(surveyPath),
      preAuditDraftBaseline,
      confirmedPurpose: effectiveConfirmedPurpose || null,
      steeringNote: steeringNoteText || null,
      intentAlignment: loadedIntentRecord || null,
      constraints: constraintsText || null,
      sceneHypothesis: sceneHypothesisText || null,
      constraintsSource,
      cleanRoomMode: cleanRoom.modeNote,
      blindCleanRoomMode: blindCleanRoom ? blindCleanRoom.modeNote : null,
      codexBinary: sdkCodexBin,
      agentsGuardState: cleanRoom.agentsGuardState,
      evidenceStats,
      resumedFromThreadId: opts.resume || null,
      discardedOffSceneCount: discardedCount,
      model: effectiveModel || "default",
      modelSource: opts.model ? resolvedAstra.source : resolvedAstra.source,
      reasoning: auditRes.usedEffort,
      watchdog,
      step1ElapsedMs,
      step2ElapsedMs,
      step1Telemetry,
      step2Telemetry,
      step1Usage,
      step2Usage,
      step1Ledger,
      step2Ledger,
      webSearch: opts.webSearch,
      blindThreadId,
      auditThreadId: activeAuditThreadId,
      usage: step2Usage,
    };

    const jsonPayload = {
      meta,
      ...(loadedIntentRecord ? { intent_alignment: loadedIntentRecord } : {}),
      blind_scout: blindParsed,
      cross_audit: auditParsed,
      ...(discardedItems.length > 0 ? { discarded_off_scene_items: discardedItems } : {}),
      ...(priorHistory.length > 0 ? { prior_audits: priorHistory } : {}),
    };
    fs.writeFileSync(jsonPath, JSON.stringify(jsonPayload, null, 2) + "\n", "utf8");
    rawJsonAlreadySaved = true;
    fs.writeFileSync(outputPath, renderMarkdown(blindParsed, auditParsed, meta), "utf8");

    console.log(`Survey Audit Markdown saved to: ${outputPath}`);
    console.log(`Survey Audit JSON saved to:     ${jsonPath}`);
    console.log(`Model & Effort: ${meta.model} (${meta.reasoning})`);
    console.log(`Audit Thread ID: ${activeAuditThreadId}`);
  } catch (err) {
    const rawReason = err?.message || String(err);
    const isStreamItemParseErr = rawReason.includes("Failed to parse item:");
    const isParseOrRenderErr =
      currentStage === "step1_parse" ||
      currentStage === "step2_parse_and_render" ||
      isStreamItemParseErr;
    const status = isStreamItemParseErr
      ? "failed_stream_item_parse"
      : isParseOrRenderErr
        ? "failed_parse_or_render"
        : "skipped_service_unavailable";
    const partialTelemetry = err?.partialTelemetry || null;
    if (!activeAuditThreadId && currentStage === "step2_cross_audit_service" && partialTelemetry?.threadId) {
      activeAuditThreadId = partialTelemetry.threadId;
    }
    if (!blindThreadId && currentStage === "step1_blind_scout_service" && partialTelemetry?.threadId) {
      blindThreadId = partialTelemetry.threadId;
    }
    if (!step1Ledger && blindThreadId && t1StartedMs > 0) {
      const step1Homes = blindCleanRoom
        ? [blindCleanRoom.cleanCodexHome, ...ledgerHomes]
        : ledgerHomes;
      step1Ledger = inspectStepRolloutLedger(step1Homes, blindThreadId, t1StartedMs);
    }
    if (!step2Ledger && activeAuditThreadId && t2StartedMs > 0) {
      step2Ledger = inspectStepRolloutLedger(ledgerHomes, activeAuditThreadId, t2StartedMs);
    }

    const meta = {
      status,
      degraded: true,
      failedStage: currentStage,
      step1Completed: Boolean(blindParsed),
      step1ElapsedMs,
      step2ElapsedMs,
      step1Telemetry,
      step2Telemetry,
      partialTelemetry,
      step1Usage,
      step2Usage,
      step1Ledger,
      step2Ledger,
      cleanRoomMode: cleanRoom.modeNote,
      codexBinary: sdkCodexBin,
      agentsGuardState: cleanRoom.agentsGuardState,
      evidenceStats,
      watchdog,
      timestamp: new Date().toISOString(),
      phase: opts.phase,
      mode: effectiveMode,
      surveyName: path.basename(surveyPath),
      preAuditDraftBaseline,
      confirmedPurpose: effectiveConfirmedPurpose || null,
      steeringNote: steeringNoteText || null,
      intentAlignment: loadedIntentRecord || null,
      constraints: constraintsText || null,
      sceneHypothesis: sceneHypothesisText || null,
      constraintsSource,
      resumedFromThreadId: opts.resume || null,
      auditThreadId: activeAuditThreadId,
      model: effectiveModel || "default",
      reasoning: usedEffort,
      webSearch: opts.webSearch,
      blindThreadId,
      reason: rawReason,
    };

    if (!rawJsonAlreadySaved) {
      const degradedJsonPayload = {
        meta,
        blind_scout: blindParsed,
        cross_audit: null,
        ...(priorHistory.length > 0 ? { prior_audits: priorHistory } : {}),
      };
      fs.writeFileSync(jsonPath, JSON.stringify(degradedJsonPayload, null, 2) + "\n", "utf8");
    }
    fs.writeFileSync(outputPath, renderDegradedMarkdown(meta, rawReason, blindParsed), "utf8");

    const tag = isParseOrRenderErr ? "CODEX_PARSE_OR_RENDER_ERROR" : "CODEX_SERVICE_UNAVAILABLE";
    console.log(
      `⚠️ [${tag}] 阶段 ${currentStage} 异常（已保留已完成步骤结果）：${rawReason
        .replace(/\r?\n+/g, " ")
        .slice(0, 400)}`
    );
    console.log(`Degraded fallback notice saved to: ${outputPath}`);
  } finally {
    if (blindCleanRoom) {
      blindCleanRoom.cleanup();
    }
    cleanRoom.cleanup();
  }
}

main().catch((err) => {
  console.error("Usage or initialization error:", err.message || err);
  process.exit(2);
});
