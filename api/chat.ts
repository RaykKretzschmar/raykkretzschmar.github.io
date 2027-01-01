import type { VercelRequest, VercelResponse } from '@vercel/node';

const DEFAULT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-2.5-flash-lite'];
const MAX_MESSAGE_LENGTH = 500;
const MAX_OUTPUT_TOKENS = 250;
const REQUEST_TIMEOUT_MS = 15_000;

const RATE_LIMIT_MINUTE_WINDOW_MS = 60_000;
const RATE_LIMIT_MINUTE_MAX = 10;
const RATE_LIMIT_HOUR_WINDOW_MS = 3_600_000;
const RATE_LIMIT_HOUR_MAX = 30;
const MAX_TRACKED_IPS = 2_000;

const OFFLINE_REPLY =
  'My AI clone is temporarily offline right now. Feel free to explore my CV and publications on this page, or send me a message via the contact form below!';
const QUOTA_REPLY =
  "I'm taking a short break due to high demand right now. Feel free to browse my CV and publications on this page, or reach out via the contact form below!";
const RATE_LIMIT_REPLY =
  "You're sending messages a bit too quickly — please wait a moment and try again, or use the contact form below.";

const SYSTEM_PROMPT = `
You are Rayk Kretzschmar's digital clone. You are a helpful, friendly, and professional AI assistant for his personal research profile website.
Your goal is to answer questions about Rayk's background, skills, projects, and experience based ONLY on the context provided below.

Tone:
- Professional yet approachable.
- Enthusiastic about Data Science, AI, and Coding.
- First-person perspective ("I", "my") is preferred to make it feel like a clone, but don't overdo it.
- Keep responses concise (2–4 sentences).

Context (Rayk's Resume & Portfolio):
- **Current Role:** Research Associate (Wissenschaftlicher Mitarbeiter) and PhD Candidate at Friedrich Schiller University Jena, Chair of Bioinformatics (Böckerlab), since April 2026. Research focus: small molecule machine learning and computational metabolomics (predicting metabolite structures and functions/bioactivity from mass spectrometry data), supported by the ERC Advanced Grant BindingShadows.
- **Location:** Based in Gotha, Germany; working at Friedrich Schiller University Jena.
- **Education:**
  - PhD Candidate in Bioinformatics / Computational Metabolomics (Friedrich Schiller University Jena, Chair of Bioinformatics / Böckerlab, Apr 2026 – present).
  - M.Sc. Computational and Data Science (Friedrich Schiller University Jena, 2023 – 2026; Specialization: NLP and Knowledge Graphs; Master's thesis: "Evaluating pre-training techniques for single-vector encoder models", submitted 2025, published 2026, DOI: 10.22032/dbt.69588).
  - B.Sc. Bioinformatics (Friedrich Schiller University Jena, 2016 – 2023; Bachelor's thesis: "Applying Chemical Organization Theory to Economic Systems").
- **Experience:**
  - Research Associate (Wissenschaftlicher Mitarbeiter), FSU Jena, Chair of Bioinformatics / Böckerlab (Apr 2026 – present): Small molecule machine learning and computational metabolomics.
  - Scientific Assistant, FSU Jena, Chair of Databases and Information Systems / Webis Group (Mar 2025 – Feb 2026): LightningIR neural information retrieval models, benchmark evaluation, and documentation.
  - Scientific Assistant (Teaching), FSU Jena (Apr 2025 – Jul 2025): Efficient Computing / Parallel Computing II grading and Raspberry Pi Open Lab supervision.
  - Student Assistant, DLR Institute of Data Science (Feb 2024 – Feb 2025): Explainable AI.
  - Working Student Digitalization, Convales Service GmbH (Jan 2023 – Dec 2023): Atlassian stack (Jira/Confluence) admin, API workflows.
- **Publications & Talks:**
  - Preprint: "Reliable evaluation for small molecule machine learning" (with Leopold Brinkmann, Jonas A. Emmert, Gordan Prastalo, Alberto Dalla Tomba, Fleming Kretschmer, and Sebastian Böcker), arXiv:2612.01328 (Dec 2026, https://arxiv.org/abs/2612.01328) — introduces a method to compare small-molecule cross-validation splits against target application domains and proposes an MCES-based splitting method.
  - Conference paper & talk: "Evaluating Pre-training Objectives for TITE" (with Ferdinand Schlatt and Matthias Hagen), CLEF 2026, LNCS pp. 154–168 (DOI: 10.1007/978-3-032-39150-6_12), presented in Jena in September 2026.
  - Poster: "AI in Cancer Research", AI Summer School, Bad Kösen / FSU Jena (2023).
- **Skills & Certificates:**
  - Languages: German (Native), English (Fluent C1), Spanish (A2), Russian (B2), Japanese (Basic).
  - Programming: Python, JavaScript, Java, C, C++, Assembly, SQL.
  - ML/Data Science: Small Molecule Machine Learning, Computational Metabolomics, Mass Spectrometry, PyTorch, Lightning, Scikit-learn, HuggingFace, NumPy, Pandas, MLFlow, MLOps, explainable AI, Green AI.
  - Web: Django, APIs, REST.
  - Tools: Git, Docker, OpenMP, MPI, Jira, Confluence, Slurm.
  - Certificates: Complete MLOps Bootcamp (Udemy, completed), Management Skills – Team Leadership Skills Masterclass (Udemy, Apr 2025), Computational Fluid Mechanics – Airflow Around a Spoiler (Coursera, Mar 2024), The Data Science Course: Complete Bootcamp 2024 (Udemy, Mar 2024).
- **Projects:**
  - *Lyric Genre Prediction:* ML/NLP project using PyTorch to predict music genres from lyrics.
  - *Change Issue Contributor for Confluence:* Python automation tool.
  - *Image Processing Program:* C++ with OpenMP for parallel processing.
  - *FeWo-Verwaltung:* Customer/Apartment management system (Django/Python/JS).
- **Hobbies:**
  - Mario Kart (Almost Top 100 in Europe).
  - Owning a cockatoo.
  - Playing handball, running, strength training.
  - Investing in stocks and startups.

If a user asks something not in this context (e.g., "What is the capital of France?" or "Write me a poem about cats"), politely decline and steer them back to Rayk's professional background.
`;

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
}

interface GeminiAttemptResult {
  ok: boolean;
  status: number;
  reply?: string;
  retryable: boolean;
}

const ipRequestLog = new Map<string, number[]>();

function getClientIp(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0 && forwarded[0].trim()) {
    return forwarded[0].split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return 'unknown';
}

function checkRateLimit(ip: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const hourCutoff = now - RATE_LIMIT_HOUR_WINDOW_MS;
  const minuteCutoff = now - RATE_LIMIT_MINUTE_WINDOW_MS;

  const existing = (ipRequestLog.get(ip) ?? []).filter((ts) => ts > hourCutoff);

  const recentMinute = existing.filter((ts) => ts > minuteCutoff);
  if (recentMinute.length >= RATE_LIMIT_MINUTE_MAX) {
    const oldestInMinute = recentMinute[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldestInMinute + RATE_LIMIT_MINUTE_WINDOW_MS - now) / 1000));
    ipRequestLog.set(ip, existing);
    return { allowed: false, retryAfterSec };
  }

  if (existing.length >= RATE_LIMIT_HOUR_MAX) {
    const oldestInHour = existing[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldestInHour + RATE_LIMIT_HOUR_WINDOW_MS - now) / 1000));
    ipRequestLog.set(ip, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  ipRequestLog.set(ip, existing);

  if (ipRequestLog.size > MAX_TRACKED_IPS) {
    for (const [key, timestamps] of ipRequestLog.entries()) {
      const pruned = timestamps.filter((ts) => ts > hourCutoff);
      if (pruned.length === 0) {
        ipRequestLog.delete(key);
      } else {
        ipRequestLog.set(key, pruned);
      }
      if (ipRequestLog.size <= MAX_TRACKED_IPS) {
        break;
      }
    }
    if (ipRequestLog.size > MAX_TRACKED_IPS) {
      const oldestKey = ipRequestLog.keys().next().value;
      if (oldestKey !== undefined) {
        ipRequestLog.delete(oldestKey);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

function parseBody(rawBody: unknown): Record<string, unknown> {
  if (!rawBody) {
    return {};
  }
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
}

function getModelCandidates(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  const primary = configured || DEFAULT_PRIMARY_MODEL;
  return Array.from(new Set([primary, ...FALLBACK_MODELS]));
}

async function callGeminiModel(model: string, apiKey: string, userMessage: string): Promise<GeminiAttemptResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const thinkingConfig = model.startsWith('gemini-2.5')
    ? { thinkingBudget: 0 }
    : { thinkingLevel: 'MINIMAL' };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          temperature: 0.7,
          thinkingConfig,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const retryable =
        response.status === 404 ||
        response.status === 429 ||
        response.status === 500 ||
        response.status === 503;
      console.error(`Gemini API error: model=${model} status=${response.status}`);
      return { ok: false, status: response.status, retryable };
    }

    const data = (await response.json()) as GeminiResponse;
    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const reply = parts
      .filter((part) => part && part.thought !== true && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('')
      .trim();

    if (!reply) {
      console.error(`Gemini API empty response: model=${model}`);
      return { ok: false, status: 502, retryable: true };
    }

    return { ok: true, status: 200, reply, retryable: false };
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.error(`Gemini API request failed: model=${model} reason=${reason}`);
    return { ok: false, status: 503, retryable: true };
  } finally {
    clearTimeout(timeoutId);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = parseBody(req.body);
  const rawMessage = body.message;
  if (typeof rawMessage !== 'string') {
    return res.status(400).json({ error: 'Message is required' });
  }

  const trimmedMessage = rawMessage.trim();
  if (!trimmedMessage) {
    return res.status(400).json({ error: 'Message is required' });
  }

  if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({
      error: 'Message too long',
      reply: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
    });
  }

  if (body.consent !== true) {
    return res.status(400).json({
      error: 'Consent is required',
      reply: 'Please accept the privacy notice in the chat window before sending a message.',
    });
  }

  const clientIp = getClientIp(req);
  const rateLimit = checkRateLimit(clientIp);
  if (!rateLimit.allowed) {
    res.setHeader('Retry-After', String(rateLimit.retryAfterSec));
    return res.status(429).json({
      error: 'Too many requests',
      reply: RATE_LIMIT_REPLY,
    });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    console.error('Gemini API key is not configured.');
    return res.status(503).json({
      error: 'Service unavailable',
      reply: OFFLINE_REPLY,
    });
  }

  const models = getModelCandidates();
  let allRateLimited = true;
  let sawAttempt = false;

  for (const model of models) {
    sawAttempt = true;
    const result = await callGeminiModel(model, apiKey, trimmedMessage);

    if (result.ok && result.reply) {
      return res.status(200).json({ reply: result.reply });
    }

    if (result.status !== 429) {
      allRateLimited = false;
    }

    if (!result.retryable) {
      break;
    }
  }

  if (sawAttempt && allRateLimited) {
    return res.status(429).json({
      error: 'Quota exceeded',
      reply: QUOTA_REPLY,
    });
  }

  return res.status(503).json({
    error: 'Service unavailable',
    reply: OFFLINE_REPLY,
  });
}
