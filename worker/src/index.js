
// GetSitePitch Worker API
// Set ALLOWED_ORIGINS to your trusted frontend origin(s).

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowedOrigins = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);

  const headers = {
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };

  if (origin && allowedOrigins.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function isAllowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  const allowedOrigins = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
  return allowedOrigins.includes(origin);
}

async function authenticateSupabase(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9._~-]+)$/i);
  if (!match) return { ok: false };

  const supabaseUrl = String(env.SUPABASE_URL || "").replace(/\/$/, "");
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !publishableKey) {
    return { ok: false, configurationError: true };
  }

  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        "apikey": publishableKey,
        "Authorization": `Bearer ${match[1]}`
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) return { ok: false };
    const user = await response.json();
    if (!user || typeof user.id !== "string" || !user.id) {
      return { ok: false };
    }
    return { ok: true, user };
  } catch {
    return { ok: false, unavailable: true };
  }
}

async function supabaseRpc(env, accessToken, functionName, args) {
  const base = String(env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  if (!base || !key) throw new Error("SUPABASE_CONFIGURATION_MISSING");
  const response = await fetch(`${base}/rest/v1/rpc/${functionName}`, {
    method: "POST",
    headers: {
      "apikey": key,
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10000)
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) {
    const message = String(data?.message || data?.details || data?.hint || raw || "Database request failed");
    if (message.includes("SCAN_QUOTA_EXCEEDED")) throw new Error("SCAN_QUOTA_EXCEEDED");
    if (message.includes("AUTH_REQUIRED")) throw new Error("AUTH_REQUIRED");
    throw new Error("SUPABASE_RPC_FAILED: " + message.slice(0, 300));
  }
  return data;
}


async function serviceRpc(env, functionName, args) {
  const base=String(env.SUPABASE_URL||"").replace(/\/$/,"");
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!base||!key) throw new Error("PAYMENT_BACKEND_NOT_CONFIGURED");
  const response=await fetch(`${base}/rest/v1/rpc/${functionName}`,{
    method:"POST",
    headers:{"apikey":key,"Authorization":`Bearer ${key}`,"Content-Type":"application/json","Accept":"application/json"},
    body:JSON.stringify(args),
    signal:AbortSignal.timeout(10000)
  });
  const raw=await response.text();
  if(!response.ok) throw new Error("PAYMENT_DATABASE_ERROR: "+raw.slice(0,200));
  try{return raw?JSON.parse(raw):null;}catch{return null;}
}
async function hmacHex(secret,message) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
function safeEqual(a,b) {
  if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;
  let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}

async function readLimitedBody(request, maxBytes) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("REQUEST_BODY_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

const json = (data, status = 200, cors = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });

const PRIVATE_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata"
]);

function isBlockedHost(host) {
  host = String(host)
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");

  if (
    PRIVATE_HOSTS.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".test") ||
    host.endsWith(".invalid")
  ) {
    return true;
  }

  if (host.includes(":")) return true;

  const v4 = host.match(
    /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
  );

  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);

    if ([a, b, c, d].some(part => part > 255)) return true;

    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }

  return false;
}

function validateUrl(raw) {
  let url;

  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new Error("Enter a valid website URL.");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only HTTP and HTTPS URLs are supported.");
  }

  if (url.username || url.password) {
    throw new Error("URLs containing credentials are not allowed.");
  }

  if (isBlockedHost(url.hostname)) {
    throw new Error("This hostname is not allowed.");
  }

  const port = Number(
    url.port || (url.protocol === "https:" ? 443 : 80)
  );

  if (![80, 443].includes(port)) {
    throw new Error("Only standard HTTP and HTTPS ports are allowed.");
  }

  url.hash = "";
  return url;
}

async function fetchPublicPage(start) {
  let current = start;

  for (let i = 0; i < 4; i++) {
    if (isBlockedHost(current.hostname)) {
      throw new Error("A redirect targeted a blocked hostname.");
    }

    const res = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "GetSitePitchBot/1.0 (+public website analysis)",
        "Accept": "text/html,application/xhtml+xml"
      },
      signal: AbortSignal.timeout(12000)
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("Location");

      if (!loc) {
        throw new Error("Website returned an invalid redirect.");
      }

      current = validateUrl(new URL(loc, current).toString());
      continue;
    }

    if (!res.ok) {
      throw new Error(`Website returned HTTP ${res.status}.`);
    }

    const type = res.headers.get("content-type") || "";

    if (
      !type.includes("text/html") &&
      !type.includes("application/xhtml+xml")
    ) {
      throw new Error("The submitted URL did not return an HTML page.");
    }

    if (!res.body) {
      throw new Error("Website returned an empty response.");
    }

    const reader = res.body.getReader();
    const chunks = [];
    const MAX_SIZE = 1_500_000;
    let size = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const remaining = MAX_SIZE - size;
      const allowedLength = Math.min(value.length, remaining);

      if (allowedLength > 0) {
        chunks.push(value.slice(0, allowedLength));
        size += allowedLength;
      }

      if (allowedLength < value.length || size >= MAX_SIZE) {
        await reader.cancel();
        break;
      }
    }

    const bytes = new Uint8Array(size);
    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }

    return {
      html: new TextDecoder().decode(bytes),
      truncated: size >= MAX_SIZE,
      url: current.toString(),
      headers: res.headers,
      status: res.status
    };
  }

  throw new Error("Too many redirects.");
}

const decode = s =>
  s.replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

function inspect(html, finalUrl, headers) {
  const text = html.replace(/<!--[\s\S]*?-->/g, " ");

  const get = re => {
    const m = text.match(re);
    return m
      ? decode(m[1].replace(/<[^>]*>/g, " ").trim())
      : "";
  };

  const title = get(/<title\b[^>]*>([\s\S]*?)<\/title>/i);

  const description = (
    text.match(
      /<meta\b(?=[^>]*\bname\s*=\s*["']description["'])[^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*>/i
    ) ||
    text.match(
      /<meta\b(?=[^>]*\bcontent\s*=\s*["']([^"']*)["'])[^>]*\bname\s*=\s*["']description["'][^>]*>/i
    ) ||
    []
  )[1] || "";

  const h1 = [...text.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
    .map(m => decode(m[1].replace(/<[^>]*>/g, " ").trim()))
    .filter(Boolean);

  const h2 = [...text.matchAll(/<h2\b[^>]*>/gi)].length;
  const images = [...text.matchAll(/<img\b[^>]*>/gi)].map(m => m[0]);

  const missingAlt = images.filter(
    x => !(/\balt\s*=\s*["'][^"']*["']/i.test(x))
  );

  const links = [
    ...text.matchAll(
      /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
    )
  ];

  const forms = [...text.matchAll(/<form\b/gi)].length;
  const tel = (text.match(/href\s*=\s*["']tel:/gi) || []).length;
  const mailto = (text.match(/href\s*=\s*["']mailto:/gi) || []).length;
  const wa = /wa\.me\/|api\.whatsapp\.com/i.test(text);

  const booking =
    /book now|book a room|reservation|appointment|schedule now/i.test(text);

  const cta =
    /contact us|get in touch|enquire|inquiry|request a quote|book now|call now|let.s talk/i.test(text);

  const viewport =
    /<meta\b[^>]*name\s*=\s*["']viewport["']/i.test(text);

  const canonical =
    /<link\b[^>]*rel\s*=\s*["']canonical["']/i.test(text);

  const robots =
    /<meta\b[^>]*name\s*=\s*["']robots["']/i.test(text);

  const jsonld =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["']/i.test(text);

  const og =
    /<meta\b[^>]*property\s*=\s*["']og:title["']/i.test(text);

  const https = new URL(finalUrl).protocol === "https:";
  const issues = [];

  const add = (
    title,
    category,
    severity,
    evidence,
    explanation,
    recommendation,
    service
  ) => issues.push({
    title,
    category,
    severity,
    evidence,
    explanation,
    recommendation,
    service
  });

  if (!title) {
    add(
      "Missing page title",
      "seo",
      "high",
      "No <title> element was found.",
      "The page does not expose a title element in the retrieved HTML.",
      "Add a unique, descriptive title that accurately reflects the business and page content.",
      "On-page SEO"
    );
  } else if (title.length > 60) {
    add(
      "Long page title",
      "seo",
      "medium",
      `Title contains ${title.length} characters.`,
      "The title is longer than a commonly recommended display length; truncation may occur.",
      "Rewrite the title to communicate the page topic clearly and concisely.",
      "On-page SEO"
    );
  }

  if (!description) {
    add(
      "Missing meta description",
      "seo",
      "high",
      "No meta description was found.",
      "Search engines may generate their own snippets instead of using a business-written summary.",
      "Write a concise, unique description that accurately summarizes the page.",
      "On-page SEO"
    );
  }

  if (h1.length === 0) {
    add(
      "Missing primary heading",
      "seo",
      "high",
      "No H1 element was found in the retrieved HTML.",
      "A clear primary heading helps visitors and assistive technologies understand the page topic.",
      "Add one descriptive H1 that communicates the page’s main purpose.",
      "On-page SEO"
    );
  }

  if (missingAlt.length) {
    add(
      "Images missing alt attributes",
      "seo",
      "medium",
      `${missingAlt.length} of ${images.length} inspected image elements have no alt attribute.`,
      "Images without an alt attribute may be inaccessible to people using screen readers.",
      "Add meaningful alt text to informative images and empty alt text to decorative images.",
      "Accessibility and SEO"
    );
  }

  if (!canonical) {
    add(
      "Canonical link not detected",
      "seo",
      "low",
      "No canonical link element was found.",
      "A canonical URL can help communicate the preferred URL for a page when duplicate versions exist.",
      "Review URL variants and add a canonical link if appropriate.",
      "Technical SEO"
    );
  }

  if (!viewport) {
    add(
      "Mobile viewport tag missing",
      "mobile",
      "high",
      "No viewport meta tag was found.",
      "Without a viewport declaration, mobile browsers may render the page at a desktop-sized layout.",
      "Add a responsive viewport meta tag and verify layouts on real devices.",
      "Mobile optimization"
    );
  }

  if (!forms && !tel && !mailto && !wa && !cta && !booking) {
    add(
      "No obvious contact or enquiry pathway detected",
      "conversion",
      "high",
      "No HTML form, telephone link, email link, WhatsApp link or common CTA text was detected.",
      "Visitors may have difficulty finding a direct way to contact the business.",
      "Add a prominent contact or enquiry action with a clear next step.",
      "Conversion optimization"
    );
  }

  if (!https) {
    add(
      "Website is not using HTTPS",
      "trust",
      "critical",
      "Final page URL uses HTTP.",
      "Data sent over an unencrypted connection may be exposed in transit.",
      "Configure HTTPS and redirect HTTP traffic to the secure version.",
      "Website development"
    );
  }

  if (!jsonld) {
    add(
      "Structured data not detected",
      "seo",
      "low",
      "No JSON-LD script was detected.",
      "Structured data can help describe entities and content to search engines when relevant.",
      "Add accurate schema markup for the business and page type where appropriate.",
      "Technical SEO"
    );
  }

  if (!og) {
    add(
      "Open Graph title not detected",
      "seo",
      "low",
      "No og:title meta property was detected.",
      "Social platforms may have less control over how the page is represented when shared.",
      "Add relevant Open Graph metadata for important landing pages.",
      "On-page SEO"
    );
  }

  const categories = {
    performance: null,
    seo: 100,
    mobile: 100,
    conversion: 100,
    trust: 100
  };

  const weights = {
    performance: 25,
    seo: 25,
    mobile: 20,
    conversion: 20,
    trust: 10
  };

  const deductions = {
    critical: 35,
    high: 20,
    medium: 10,
    low: 4
  };

  for (const issue of issues) {
    const key = issue.category;
    if (categories[key] !== null) {
      categories[key] = Math.max(
        0,
        categories[key] - deductions[issue.severity]
      );
    }
  }

  const available = Object.keys(categories)
    .filter(key => categories[key] !== null);

  const weight = available.reduce(
    (sum, key) => sum + weights[key],
    0
  );

  const score = Math.round(
    available.reduce(
      (sum, key) => sum + categories[key] * weights[key],
      0
    ) / weight
  );

  return {
    url: finalUrl,
    score,
    categoryScores: categories,
    issues,
    summary:
      `The page scan inspected title and metadata, heading structure, image alt attributes, contact and booking signals, mobile viewport configuration, structured data and basic transport security. ${issues.length} potential opportunities were identified. Performance scoring was not included because PageSpeed data is not configured.`,
    metrics: {
      title,
      description,
      h1Count: h1.length,
      h2Count: h2,
      images: images.length,
      imagesMissingAlt: missingAlt.length,
      links: links.length,
      forms,
      phoneLinks: tel,
      emailLinks: mailto,
      whatsapp: wa,
      booking,
      https,
      viewport,
      canonical,
      robots,
      jsonld,
      openGraph: og,
      securityHeaders: {
        hsts: headers.get("strict-transport-security") !== null,
        csp: headers.get("content-security-policy") !== null,
        xfo: headers.get("x-frame-options") !== null
      }
    }
  };
}

async function addPageSpeed(report, env) {
  if (!env.PAGESPEED_API_KEY) return report;

  async function fetchStrategy(strategy) {
    const url = new URL(
      "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"
    );

    url.searchParams.set("url", report.url);
    url.searchParams.set("strategy", strategy);
    url.searchParams.set("key", env.PAGESPEED_API_KEY);

    for (const category of [
      "performance",
      "accessibility",
      "best-practices",
      "seo"
    ]) {
      url.searchParams.append("category", category);
    }

    const response = await fetch(url, {
      signal: AbortSignal.timeout(20000)
    });

    if (!response.ok) return null;

    const data = await response.json();
    const lighthouse = data.lighthouseResult || {};
    const categories = lighthouse.categories || {};
    const audits = lighthouse.audits || {};

    return {
      performance: categories.performance?.score == null
        ? null
        : Math.round(categories.performance.score * 100),

      accessibility: categories.accessibility?.score == null
        ? null
        : Math.round(categories.accessibility.score * 100),

      bestPractices: categories["best-practices"]?.score == null
        ? null
        : Math.round(categories["best-practices"].score * 100),

      seo: categories.seo?.score == null
        ? null
        : Math.round(categories.seo.score * 100),

      lcp: audits["largest-contentful-paint"]?.displayValue || null,
      cls: audits["cumulative-layout-shift"]?.displayValue || null,
      fcp: audits["first-contentful-paint"]?.displayValue || null,
      tbt: audits["total-blocking-time"]?.displayValue || null,
      opportunities: Object.entries(categories).flatMap(([categoryName,category]) =>
        (category?.auditRefs||[]).map(ref=>({ref,categoryName,audit:audits[ref.id]}))
          .filter(item=>item.audit && typeof item.audit.score==="number" && item.audit.score<0.9 &&
            !["notApplicable","manual","informative"].includes(item.audit.scoreDisplayMode))
          .map(item=>({
            id:item.ref.id,title:item.audit.title||item.ref.id,
            description:item.audit.description||"Lighthouse identified an opportunity to improve this area.",
            displayValue:item.audit.displayValue||"",
            score:item.audit.score,category:item.categoryName
          }))
      ).slice(0,18)
    };
  }

  try {
    const [desktop, mobile] = await Promise.all([
      fetchStrategy("desktop"),
      fetchStrategy("mobile")
    ]);

    if (!desktop && !mobile) return report;

    const seenAuditIds=new Set(report.issues.map(issue=>String(issue.title).toLowerCase()));
    const auditCandidates=[...(mobile?.opportunities||[]),...(desktop?.opportunities||[])];
    for(const item of auditCandidates) {
      const title=String(item.title||"").trim();
      if(!title||seenAuditIds.has(title.toLowerCase())) continue;
      seenAuditIds.add(title.toLowerCase());
      const category=item.category==="seo"?"seo":
        item.category==="accessibility"||item.category==="best-practices"?"trust":"performance";
      const severity=item.score<=0.25?"high":"medium";
      report.issues.push({
        title:"Lighthouse: "+title,
        category,severity,
        evidence:[item.displayValue,item.id].filter(Boolean).join(" · "),
        explanation:item.description,
        recommendation:"Review the Lighthouse audit details and implement the recommended change. Re-run mobile and desktop PageSpeed tests after deployment.",
        service:category==="seo"?"Technical SEO":category==="trust"?"Accessibility and quality improvements":"Website performance optimization"
      });
    }

    report.metrics.pageSpeed = {
      desktop,
      mobile,
      performance: desktop?.performance ?? mobile?.performance ?? null,
      mobilePerformance: mobile?.performance ?? null,
      accessibility:
        mobile?.accessibility ?? desktop?.accessibility ?? null,
      bestPractices:
        mobile?.bestPractices ?? desktop?.bestPractices ?? null,
      seo: mobile?.seo ?? desktop?.seo ?? null,
      lcp: mobile?.lcp ?? desktop?.lcp ?? null,
      cls: mobile?.cls ?? desktop?.cls ?? null,
      fcp: mobile?.fcp ?? desktop?.fcp ?? null,
      tbt: mobile?.tbt ?? desktop?.tbt ?? null
    };

    if (desktop?.performance != null) {
      report.categoryScores.performance = desktop.performance;
    }

    if (mobile?.performance != null) {
      report.categoryScores.mobile = mobile.performance;
    }

    const weights = {
      performance: 25,
      seo: 25,
      mobile: 20,
      conversion: 20,
      trust: 10
    };

    const scores = report.categoryScores;

    const availableKeys = Object.keys(weights).filter(
      key =>
        scores[key] !== null &&
        Number.isFinite(scores[key])
    );

    const totalWeight = availableKeys.reduce(
      (sum, key) => sum + weights[key],
      0
    );

    if (totalWeight > 0) {
      report.score = Math.round(
        availableKeys.reduce(
          (sum, key) => sum + scores[key] * weights[key],
          0
        ) / totalWeight
      );
    }
  } catch {
    // Keep the HTML-based report if PageSpeed is unavailable or times out.
  }

  return report;
}


// Optional Google integrations: OAuth state is one-time, and tokens are AES-256-GCM encrypted at rest.
const GOOGLE_SCOPES=["openid","email","profile","https://www.googleapis.com/auth/webmasters.readonly","https://www.googleapis.com/auth/analytics.readonly"];
function bytesToB64(bytes){let s="";for(const b of new Uint8Array(bytes))s+=String.fromCharCode(b);return btoa(s);}
function b64ToBytes(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
async function sha256Hex(s){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("");}
async function googleKey(env){if(!env.GOOGLE_TOKEN_ENCRYPTION_KEY)throw Error("GOOGLE_ENCRYPTION_KEY_MISSING");const raw=b64ToBytes(env.GOOGLE_TOKEN_ENCRYPTION_KEY);if(raw.length!==32)throw Error("GOOGLE_ENCRYPTION_KEY_INVALID");return crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);}
async function encryptGoogleTokens(tokens,env){const iv=crypto.getRandomValues(new Uint8Array(12));const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},await googleKey(env),new TextEncoder().encode(JSON.stringify(tokens)));return{encrypted_tokens:bytesToB64(cipher),token_iv:bytesToB64(iv)};}
async function decryptGoogleTokens(row,env){const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64ToBytes(row.token_iv)},await googleKey(env),b64ToBytes(row.encrypted_tokens));return JSON.parse(new TextDecoder().decode(plain));}
function googleHeaders(env){const k=env.SUPABASE_SERVICE_ROLE_KEY;if(!k)throw Error("GOOGLE_BACKEND_NOT_CONFIGURED");return{apikey:k,Authorization:"Bearer "+k,"Content-Type":"application/json",Accept:"application/json"};}
async function googleDb(env,path,options={}){const base=String(env.SUPABASE_URL||"").replace(/\/$/,"");if(!base)throw Error("SUPABASE_CONFIGURATION_MISSING");const r=await fetch(base+"/rest/v1/"+path,{...options,headers:{...googleHeaders(env),...(options.headers||{})},signal:AbortSignal.timeout(12000)});const raw=await r.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{}if(!r.ok)throw Error("GOOGLE_DATABASE_ERROR: "+String(data?.message||raw||r.status).slice(0,160));return data;}
function googleRedirectUri(request,env){return String(env.GOOGLE_REDIRECT_URI||new URL("/api/google/callback",request.url).toString());}
async function googleConnection(env,userId){const rows=await googleDb(env,"google_connections?select=*&user_id=eq."+encodeURIComponent(userId)+"&limit=1");return rows?.[0]||null;}
async function googleAccessToken(env,userId){const row=await googleConnection(env,userId);if(!row)throw Error("GOOGLE_NOT_CONNECTED");let t=await decryptGoogleTokens(row,env);if(!t.access_token||Number(t.expires_at||0)<Date.now()+60000){if(!t.refresh_token)throw Error("GOOGLE_RECONNECT_REQUIRED");const form=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:t.refresh_token,grant_type:"refresh_token"});const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form,signal:AbortSignal.timeout(12000)});const fresh=await r.json().catch(()=>({}));if(!r.ok||!fresh.access_token)throw Error("GOOGLE_TOKEN_REFRESH_FAILED");t={...t,...fresh,refresh_token:t.refresh_token,expires_at:Date.now()+Number(fresh.expires_in||3600)*1000};const enc=await encryptGoogleTokens(t,env);await googleDb(env,"google_connections?user_id=eq."+encodeURIComponent(userId),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({...enc,expires_at:new Date(t.expires_at).toISOString()})});}return{token:t.access_token,row};}
async function googleFetch(url,token,options={}){const r=await fetch(url,{...options,headers:{Authorization:"Bearer "+token,...(options.headers||{})},signal:AbortSignal.timeout(20000)});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(String(d?.error?.message||"Google API request failed").slice(0,200));return d;}
function validGoogleRange(r){if(!r||typeof r.start!=="string"||typeof r.end!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(r.start)||!/^\d{4}-\d{2}-\d{2}$/.test(r.end)||r.start>r.end)return false;const valid=d=>{const x=new Date(d+"T00:00:00Z");return Number.isFinite(x.getTime())&&x.toISOString().slice(0,10)===d;};return valid(r.start)&&valid(r.end);}
async function gscQuery(token,site,start,end,dimensions=[]){return googleFetch("https://www.googleapis.com/webmasters/v3/sites/"+encodeURIComponent(site)+"/searchAnalytics/query",token,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({startDate:start,endDate:end,dimensions,rowLimit:1000,type:"web"})});}
async function gaReport(token,property,range,dimensions,metrics,limit=100){return googleFetch("https://analyticsdata.googleapis.com/v1beta/properties/"+encodeURIComponent(property)+":runReport",token,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dateRanges:[{startDate:range.start,endDate:range.end}],...(dimensions?.length?{dimensions:dimensions.map(name=>({name}))}:{}),metrics:metrics.map(name=>({name})),limit,keepEmptyRows:true})});}
async function googleProperties(token){const sites=await googleFetch("https://www.googleapis.com/webmasters/v3/sites",token);const accounts=[];let pageToken="";for(let page=0;page<10;page++){const endpoint=new URL("https://analyticsadmin.googleapis.com/v1beta/accountSummaries");endpoint.searchParams.set("pageSize","200");if(pageToken)endpoint.searchParams.set("pageToken",pageToken);const data=await googleFetch(endpoint.toString(),token);accounts.push(...(data.accountSummaries||[]));pageToken=data.nextPageToken||"";if(!pageToken)break;}const analytics=[];for(const a of accounts)for(const p of a.propertySummaries||[])if(p.property?.startsWith("properties/"))analytics.push({id:p.property.slice(10),displayName:p.displayName||p.property,account:a.displayName||""});return{searchConsole:(sites.siteEntry||[]).map(s=>({siteUrl:s.siteUrl,permissionLevel:s.permissionLevel})),analytics};}
function gscTotals(r){const x=r?.rows?.[0]||{};return{clicks:Number(x.clicks||0),impressions:Number(x.impressions||0),ctr:Number(x.ctr||0),position:Number(x.position||0)};}
function reportRows(r){return{headers:(r.dimensionHeaders||[]).map(x=>x.name),rows:(r.rows||[]).map(x=>({dimension:x.dimensionValues?.map(v=>v.value).join(" · ")||"",metrics:(x.metricValues||[]).map(v=>Number(v.value||0))}))};}
function gscRows(r){return{headers:["clicks","impressions","ctr (%)","position"],rows:(r.rows||[]).map(x=>({dimension:x.keys?.[0]||"",metrics:[Number(x.clicks||0),Number(x.impressions||0),Number(x.ctr||0)*100,Number(x.position||0)]}))};}
async function googleReport(token,site,property,current,previous){
 const metrics=["totalUsers","sessions","engagedSessions","engagementRate","screenPageViews","conversions"];
 const [gNow,gPrev,gDates,gQueries,gPages,gaNow,gaPrev,gaDates,gaChannels,gaLanding]=await Promise.all([
  gscQuery(token,site,current.start,current.end),gscQuery(token,site,previous.start,previous.end),
  gscQuery(token,site,current.start,current.end,["date"]),gscQuery(token,site,current.start,current.end,["query"]),gscQuery(token,site,current.start,current.end,["page"]),
  gaReport(token,property,current,[],metrics,1),gaReport(token,property,previous,[],metrics,1),
  gaReport(token,property,current,["date"],["totalUsers","sessions"],1000),
  gaReport(token,property,current,["sessionDefaultChannelGroup"],["sessions","totalUsers"],12),
  gaReport(token,property,current,["landingPagePlusQueryString"],["sessions","totalUsers","conversions"],12)
 ]);
 const values=r=>Object.fromEntries(metrics.map((m,i)=>[m,Number(r?.rows?.[0]?.metricValues?.[i]?.value||0)]));
 return{searchConsole:{current:gscTotals(gNow),previous:gscTotals(gPrev),daily:gscRows(gDates),topQueries:gscRows(gQueries),topPages:gscRows(gPages)},analytics:{current:values(gaNow),previous:values(gaPrev),daily:reportRows(gaDates),channels:reportRows(gaChannels),landingPages:reportRows(gaLanding)}};
}

export default {
  async fetch(request, env) {
    const cors = getCorsHeaders(request, env);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      if (!isAllowedOrigin(request, env)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, {
        status: 204,
        headers: cors
      });
    }

    if (
      url.pathname === "/api/health" &&
      request.method === "GET"
    ) {
      return json(
        {
          ok: true,
          service: "GetSitePitch API",
          version: "0.6.0",
          integrations: {
            supabaseAuth: Boolean(env.SUPABASE_URL && (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY)),
            razorpayCheckout: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.SUPABASE_SERVICE_ROLE_KEY),
            razorpayWebhook: Boolean(env.RAZORPAY_WEBHOOK_SECRET && env.SUPABASE_SERVICE_ROLE_KEY),
            googleOAuth: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
            googleReportingStorage: Boolean(env.GOOGLE_TOKEN_ENCRYPTION_KEY && env.SUPABASE_SERVICE_ROLE_KEY),
            pageSpeed: Boolean(env.PAGESPEED_API_KEY)
          }
        },
        200,
        cors
      );
    }


    if(url.pathname==="/api/razorpay/order" && request.method==="POST") {
      if(!isAllowedOrigin(request,env)) return json({error:"This website origin is not allowed."},403,cors);
      const auth=await authenticateSupabase(request,env);
      if(!auth.ok) return json({error:"Sign in before purchasing a plan."},401,cors);
      if(!env.RAZORPAY_KEY_ID||!env.RAZORPAY_KEY_SECRET||!env.SUPABASE_SERVICE_ROLE_KEY)
        return json({error:"Payments are not configured yet. Please contact support."},503,cors);
      try {
        const body=await request.json();
        const plans={pro_inr:{amount:49900,currency:"INR",label:"GetSitePitch Pro — 30 days"},lifetime_inr:{amount:149900,currency:"INR",label:"GetSitePitch Lifetime — 100 scans"}};
        const plan=plans[body?.plan_code];
        if(!plan) return json({error:"Choose a valid plan."},400,cors);
        const receipt="gsp_"+crypto.randomUUID().replace(/-/g,"").slice(0,24);
        const credentials=btoa(env.RAZORPAY_KEY_ID+":"+env.RAZORPAY_KEY_SECRET);
        const response=await fetch("https://api.razorpay.com/v1/orders",{
          method:"POST",headers:{"Authorization":"Basic "+credentials,"Content-Type":"application/json"},
          body:JSON.stringify({amount:plan.amount,currency:plan.currency,receipt,notes:{user_id:auth.user.id,plan_code:body.plan_code,product:"GetSitePitch"}}),
          signal:AbortSignal.timeout(15000)
        });
        const order=await response.json().catch(()=>({}));
        if(!response.ok||!order.id) return json({error:"Razorpay could not create the order. Please retry."},502,cors);
        await serviceRpc(env,"create_pending_razorpay_payment",{p_user_id:auth.user.id,p_order_id:order.id,p_amount_minor:plan.amount,p_currency:plan.currency,p_plan_code:body.plan_code});
        return json({key_id:env.RAZORPAY_KEY_ID,order_id:order.id,amount:plan.amount,currency:plan.currency,name:"GetSitePitch by XKULTEK",description:plan.label},200,cors);
      } catch(error) {
        return json({error:error.message==="PAYMENT_BACKEND_NOT_CONFIGURED"?"Payment backend is not fully configured.": "Unable to start checkout. Please try again."},503,cors);
      }
    }

    if(url.pathname==="/api/razorpay/verify" && request.method==="POST") {
      if(!isAllowedOrigin(request,env)) return json({error:"This website origin is not allowed."},403,cors);
      const auth=await authenticateSupabase(request,env);
      if(!auth.ok) return json({error:"Sign in again before confirming payment."},401,cors);
      if(!env.RAZORPAY_KEY_ID||!env.RAZORPAY_KEY_SECRET||!env.SUPABASE_SERVICE_ROLE_KEY) return json({error:"Payment verification is not configured."},503,cors);
      try {
        const body=await request.json();
        const orderId=String(body?.razorpay_order_id||"");
        const paymentId=String(body?.razorpay_payment_id||"");
        const signature=String(body?.razorpay_signature||"");
        if(!orderId||!paymentId||!signature) return json({error:"Payment details are incomplete."},400,cors);
        const expected=await hmacHex(env.RAZORPAY_KEY_SECRET,orderId+"|"+paymentId);
        if(!safeEqual(expected,signature)) return json({error:"Payment signature could not be verified."},400,cors);
        const credentials=btoa(env.RAZORPAY_KEY_ID+":"+env.RAZORPAY_KEY_SECRET);
        const paymentResponse=await fetch("https://api.razorpay.com/v1/payments/"+encodeURIComponent(paymentId),{
          headers:{"Authorization":"Basic "+credentials},signal:AbortSignal.timeout(12000)
        });
        const payment=await paymentResponse.json().catch(()=>({}));
        const allowedAmounts=new Set([49900,149900]);
        if(!paymentResponse.ok||payment.status!=="captured"||payment.order_id!==orderId||
          payment.currency!=="INR"||!allowedAmounts.has(Number(payment.amount))) {
          return json({error:"Razorpay has not confirmed a captured payment for this order yet."},409,cors);
        }
        const activated=await serviceRpc(env,"activate_razorpay_payment",{p_user_id:auth.user.id,p_order_id:orderId,p_payment_id:paymentId});
        return json({ok:true,activation:activated},200,cors);
      } catch(error) {
        return json({error:"Payment was received by checkout but could not be confirmed. Contact support with your Razorpay payment ID."},503,cors);
      }
    }

    if(url.pathname==="/api/razorpay/webhook" && request.method==="POST") {
      if(!env.RAZORPAY_WEBHOOK_SECRET||!env.SUPABASE_SERVICE_ROLE_KEY) return json({error:"Webhook is not configured."},503);
      let raw;
      try { raw=await readLimitedBody(request,262144); }
      catch { return json({error:"Webhook payload is too large or could not be read."},413); }
      const signature=request.headers.get("X-Razorpay-Signature")||"";
      const expected=await hmacHex(env.RAZORPAY_WEBHOOK_SECRET,raw);
      if(!safeEqual(expected,signature)) return json({error:"Invalid webhook signature."},400);
      try {
        const event=JSON.parse(raw);
        if(event.event==="payment.captured") {
          const entity=event.payload?.payment?.entity||{};
          if(entity.order_id&&entity.id&&entity.status==="captured"&&entity.currency==="INR"&&[49900,149900].includes(Number(entity.amount))) {
            const base=String(env.SUPABASE_URL||"").replace(/\/$/,"");
            const key=env.SUPABASE_SERVICE_ROLE_KEY;
            const lookup=await fetch(base+"/rest/v1/payments?select=user_id,amount_minor,currency,status&provider=eq.razorpay&provider_order_id=eq."+encodeURIComponent(entity.order_id),{headers:{"apikey":key,"Authorization":`Bearer ${key}`},signal:AbortSignal.timeout(10000)});
            if(!lookup.ok) throw new Error("PAYMENT_LOOKUP_FAILED");
            const rows=await lookup.json();
            if(rows?.[0]?.user_id&&Number(rows[0].amount_minor)===Number(entity.amount)&&rows[0].currency===entity.currency)
              await serviceRpc(env,"activate_razorpay_payment",{p_user_id:rows[0].user_id,p_order_id:entity.order_id,p_payment_id:entity.id});
          }
        }
        return json({ok:true},200);
      } catch {
        return json({error:"Webhook processing failed."},500);
      }
    }


    if(url.pathname==="/api/google/connect"&&request.method==="POST"){
      if(!isAllowedOrigin(request,env))return json({error:"This website origin is not allowed."},403,cors);
      const auth=await authenticateSupabase(request,env);if(!auth.ok)return json({error:"Sign in before connecting Google."},401,cors);
      if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_TOKEN_ENCRYPTION_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Google integration is not configured on this deployment yet."},503,cors);
      try{const state=bytesToB64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");const hash=await sha256Hex(state);await googleDb(env,"google_oauth_states",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({state_hash:hash,user_id:auth.user.id,expires_at:new Date(Date.now()+600000).toISOString()})});const p=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:googleRedirectUri(request,env),response_type:"code",scope:GOOGLE_SCOPES.join(" "),access_type:"offline",prompt:"consent",include_granted_scopes:"true",state});return json({authorization_url:"https://accounts.google.com/o/oauth2/v2/auth?"+p.toString()},200,cors);}catch{return json({error:"Unable to start Google authorization. Check the Worker configuration and database migration."},503,cors);}
    }
    if(url.pathname==="/api/google/callback"&&request.method==="GET"){
      const state=url.searchParams.get("state")||"",code=url.searchParams.get("code")||"",front=String(env.GOOGLE_FRONTEND_URL||"https://getsitepitch.pages.dev/app.html#analytics");
      const redirect=(key,msg)=>Response.redirect(front.replace(/#.*$/,"")+"?"+key+"="+encodeURIComponent(msg)+"#analytics",302);
      if(!state||!code||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_TOKEN_ENCRYPTION_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return redirect("google_error","Google authorization could not be completed.");
      try{const hash=await sha256Hex(state),rows=await googleDb(env,"google_oauth_states?select=user_id,expires_at&state_hash=eq."+encodeURIComponent(hash)+"&limit=1"),rec=rows?.[0];if(!rec||new Date(rec.expires_at).getTime()<Date.now())return redirect("google_error","Google authorization expired. Please connect again.");await googleDb(env,"google_oauth_states?state_hash=eq."+encodeURIComponent(hash),{method:"DELETE"});const form=new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:googleRedirectUri(request,env),grant_type:"authorization_code"});const tr=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form,signal:AbortSignal.timeout(15000)}),tokens=await tr.json().catch(()=>({}));if(!tr.ok||!tokens.access_token)return redirect("google_error","Google did not return an access token. Check OAuth redirect settings.");tokens.expires_at=Date.now()+Number(tokens.expires_in||3600)*1000;if(!tokens.refresh_token){const previous=await googleConnection(env,rec.user_id);if(previous){const prior=await decryptGoogleTokens(previous,env);tokens.refresh_token=prior.refresh_token;}}const info=await googleFetch("https://openidconnect.googleapis.com/v1/userinfo",tokens.access_token),enc=await encryptGoogleTokens(tokens,env);await googleDb(env,"google_connections",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({user_id:rec.user_id,email:info.email||null,...enc,expires_at:new Date(tokens.expires_at).toISOString(),scopes:tokens.scope||GOOGLE_SCOPES.join(" ")})});return Response.redirect(front.replace(/#.*$/,"")+"?google_connected=1#analytics",302);}catch{return redirect("google_error","Could not save the Google connection. Check the migration and encryption secret.");}
    }
    if(url.pathname.startsWith("/api/google/")){
      if(!isAllowedOrigin(request,env))return json({error:"This website origin is not allowed."},403,cors);
      const auth=await authenticateSupabase(request,env);if(!auth.ok)return json({error:"Sign in again to use Google integrations."},401,cors);
      if(!env.SUPABASE_SERVICE_ROLE_KEY||!env.GOOGLE_TOKEN_ENCRYPTION_KEY)return json({error:"Google integration backend is not configured."},503,cors);
      try{
        const path=url.pathname;
        if(path==="/api/google/disconnect"&&request.method==="POST"){await googleDb(env,"google_connections?user_id=eq."+encodeURIComponent(auth.user.id),{method:"DELETE"});return json({ok:true},200,cors);}
        if(path==="/api/google/status"&&request.method==="GET"){const row=await googleConnection(env,auth.user.id);return json({connected:Boolean(row),email:row?.email||null,searchConsoleSite:row?.selected_sc_site||null,analyticsProperty:row?.selected_ga4_property||null},200,cors);}
        const conn=await googleAccessToken(env,auth.user.id);
        if(path==="/api/google/properties"&&request.method==="GET"){const p=await googleProperties(conn.token);return json({...p,selected:{searchConsoleSite:conn.row.selected_sc_site||"",analyticsProperty:conn.row.selected_ga4_property||""}},200,cors);}
        if(path==="/api/google/select"&&request.method==="POST"){const b=await request.json(),site=String(b.searchConsoleSite||"").slice(0,500),property=String(b.analyticsProperty||"").replace(/^properties\//,"").slice(0,40);if(!site||!/^\d{1,30}$/.test(property))return json({error:"Select both a Search Console site and a GA4 property."},400,cors);const p=await googleProperties(conn.token);if(!p.searchConsole.some(x=>x.siteUrl===site)||!p.analytics.some(x=>x.id===property))return json({error:"Selected properties are not available to this Google account."},403,cors);await googleDb(env,"google_connections?user_id=eq."+encodeURIComponent(auth.user.id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({selected_sc_site:site,selected_ga4_property:property})});return json({ok:true},200,cors);}
        if(path==="/api/google/report"&&request.method==="POST"){const b=await request.json(),c=b.current,p=b.previous,today=new Date(Date.now()-86400000).toISOString().slice(0,10);if(!validGoogleRange(c)||!validGoogleRange(p)||c.end>today||p.end>today)return json({error:"Choose valid date ranges ending before today. Google reporting data may be delayed."},400,cors);if((Date.parse(c.end)-Date.parse(c.start))/86400000>400||(Date.parse(p.end)-Date.parse(p.start))/86400000>400)return json({error:"Each date range must be 400 days or shorter."},400,cors);const site=conn.row.selected_sc_site,property=conn.row.selected_ga4_property;if(!site||!property)return json({error:"Choose both Google properties first."},409,cors);return json({ok:true,site,property,current:c,previous:p,report:await googleReport(conn.token,site,property,c,p)},200,cors);}
      }catch(e){const m=e.message==="GOOGLE_NOT_CONNECTED"?"Connect a Google account first.":e.message==="GOOGLE_RECONNECT_REQUIRED"||e.message==="GOOGLE_TOKEN_REFRESH_FAILED"?"Your Google connection needs to be refreshed. Disconnect and reconnect.":e.message==="GOOGLE_BACKEND_NOT_CONFIGURED"?"Google integration backend is not configured.":String(e.message||"Google request failed.").slice(0,220);return json({error:m},503,cors);}
    }

    if (url.pathname === "/api/workspace" && request.method === "GET") {
      if (!isAllowedOrigin(request, env)) {
        return json({ error: "This website origin is not allowed." }, 403, cors);
      }
      const auth = await authenticateSupabase(request, env);
      if (!auth.ok) {
        return json({ error: "Sign in again to load your workspace." }, auth.unavailable ? 503 : 401, cors);
      }
      try {
        const accessToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
        const snapshot = await supabaseRpc(env, accessToken, "get_my_workspace_snapshot", { p_limit: 100 });
        return json(snapshot || { scans: [], usage: { used: 0, limit: 3, remaining: 3, plan: "free" } }, 200, cors);
      } catch {
        return json({ error: "Unable to load saved scans right now. Please try again." }, 503, cors);
      }
    }

    if (
      url.pathname === "/api/scan" &&
      request.method === "POST"
    ) {
      if (!isAllowedOrigin(request, env)) {
        return json(
          { error: "This website origin is not allowed." },
          403,
          cors
        );
      }

      const auth = await authenticateSupabase(request, env);

      if (!auth.ok) {
        const message = auth.configurationError
          ? "The scanning service is not configured for authenticated access."
          : auth.unavailable
            ? "Authentication service is temporarily unavailable. Please retry."
            : "Sign in again to run a website scan.";

        return json(
          { error: message },
          auth.unavailable || auth.configurationError ? 503 : 401,
          cors
        );
      }

      try {
        const contentType = request.headers.get("Content-Type") || "";

        if (!contentType.toLowerCase().includes("application/json")) {
          return json(
            { error: "Content-Type must be application/json." },
            415,
            cors
          );
        }

        const contentLength = Number(
          request.headers.get("Content-Length") || 0
        );

        if (contentLength > 8192) {
          return json(
            { error: "Request body is too large." },
            413,
            cors
          );
        }

        let rawBody;
        try {
          rawBody = await readLimitedBody(request, 8192);
        } catch (bodyError) {
          if (bodyError.message === "REQUEST_BODY_TOO_LARGE") {
            return json({ error: "Request body is too large." }, 413, cors);
          }
          throw bodyError;
        }

        let body;

        try {
          body = JSON.parse(rawBody);
        } catch {
          return json(
            { error: "Request body must contain valid JSON." },
            400,
            cors
          );
        }

        if (
          !body ||
          typeof body.url !== "string" ||
          body.url.length === 0 ||
          body.url.length > 2048
        ) {
          return json(
            { error: "A valid website URL is required." },
            400,
            cors
          );
        }

        const target = validateUrl(body.url);
        const accessToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");

        // Database-backed rate limiting is atomic per authenticated user.
        const rateAllowed = await supabaseRpc(env, accessToken, "check_scan_rate_limit", {
          p_max_requests: 10,
          p_window_seconds: 60
        });
        if (rateAllowed !== true) {
          return json({ error: "Too many scan requests. Please wait a minute and try again." }, 429, cors);
        }

        // Reject exhausted accounts before spending time or PageSpeed quota fetching a target.
        const usageBeforeScan = await supabaseRpc(env, accessToken, "get_my_scan_usage", {});
        if (Number(usageBeforeScan?.remaining ?? 0) <= 0) {
          return json({ error: "You have reached the scan limit for your current plan. Upgrade your plan to continue.", usage: usageBeforeScan }, 429, cors);
        }

        const page = await fetchPublicPage(target);
        let report = inspect(page.html, page.url, page.headers);
        report.metrics.htmlTruncated = Boolean(page.truncated);
        report.metrics.scanCompleteness = page.truncated ? "partial" : "complete";
        report = await addPageSpeed(report, env);

        // The SQL RPC enforces plan limits and writes the completed scan atomically.
        const saved = await supabaseRpc(env, accessToken, "record_scan_report", {
          p_url: page.url,
          p_scanner_version: "0.5.0",
          p_report: report
        });

        return json(
          {
            report,
            scan: { id: saved?.scan_id || null },
            usage: {
              used: Number(saved?.used || 0),
              limit: Number(saved?.limit || 3),
              remaining: Number(saved?.remaining || 0),
              plan: saved?.plan_code || "free"
            },
            scannerVersion: "0.4.0",
            scannedAt: new Date().toISOString()
          },
          200,
          cors
        );
      } catch (error) {
        const internalMessage = String(error?.message || "");
        const quotaExceeded = internalMessage.includes("SCAN_QUOTA_EXCEEDED");
        const databaseFailure = internalMessage.startsWith("SUPABASE_RPC_FAILED") || internalMessage.includes("SUPABASE_CONFIGURATION_MISSING");
        const message = quotaExceeded
          ? "You have reached the scan limit for your current plan. Upgrade your plan to continue."
          : databaseFailure
            ? "The account service is temporarily unavailable. Please try again shortly."
            : error?.name === "TimeoutError"
              ? "The website took too long to respond."
              : internalMessage === "AUTH_REQUIRED"
                ? "Sign in again to run a website scan."
                : internalMessage || "Unable to scan this website.";

        const status = quotaExceeded ? 429 : databaseFailure ? 503 : error?.name === "TimeoutError" ? 504 : 400;

        return json(
          { error: message },
          status,
          cors
        );
      }
    }

    return json(
      { error: "Not found" },
      404,
      cors
    );
  }
};
