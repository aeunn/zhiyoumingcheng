const http = require('http');
const https = require('https');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('fs');
const path = require('path');
const { createAIChatPlan, formatAIChatAnswer } = require('./ai-catalog');
const sqlite3 = require('sqlite3').verbose();
require('dotenv').config();

const PORT = process.env.PORT || 8080;

const AMAP_SERVER_KEY = process.env.AMAP_SERVER_KEY?.trim();

// 豆包 AI 配置
const ARK_API_KEY = process.env.ARK_API_KEY;
const ARK_MODEL = process.env.ARK_MODEL;

const db = new sqlite3.Database('favorites.db');

db.run(`
    CREATE TABLE IF NOT EXISTS favorites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        attraction_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        category TEXT,
        address TEXT,
        rating INTEGER,
        history TEXT,
        poetry TEXT,
        coordinates TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

const publicRoot = fs.realpathSync(__dirname);
const homePage = ['index.html', 'text/html; charset=utf-8'];
const publicFiles = new Map([
    ['/', homePage],
    ['/index.html', homePage],
    ['/main.js', ['main.js', 'text/javascript; charset=utf-8']],
    ['/i18n.js', ['i18n.js', 'text/javascript; charset=utf-8']],
    ['/style.css', ['style.css', 'text/css; charset=utf-8']],
    ['/data/attractions.geojson', ['data/attractions.geojson', 'application/geo+json']]
]);

function generateAirQuality() {
    const aqi = Math.floor(Math.random() * 150) + 30;
    const pm25 = Math.floor(Math.random() * 80) + 10;
    const pm10 = Math.floor(Math.random() * 100) + 20;
    const so2 = Math.floor(Math.random() * 20) + 1;
    const no2 = Math.floor(Math.random() * 60) + 10;
    const co = (Math.random() * 2 + 0.3).toFixed(1);
    const o3 = Math.floor(Math.random() * 100) + 20;
    
    let level, color, advice;
    if (aqi <= 50) {
        level = '优';
        color = '#00e400';
        advice = '空气质量良好，适合户外活动';
    } else if (aqi <= 100) {
        level = '良';
        color = '#ffff00';
        advice = '空气质量可接受，敏感人群需注意';
    } else if (aqi <= 150) {
        level = '轻度污染';
        color = '#ff7e00';
        advice = '敏感人群应减少户外活动';
    } else if (aqi <= 200) {
        level = '中度污染';
        color = '#ff0000';
        advice = '所有人应减少户外活动';
    } else {
        level = '重度污染';
        color = '#99004c';
        advice = '避免户外活动，关闭门窗';
    }
    
    const pollutants = [];
    if (pm25 > 75) pollutants.push('PM2.5');
    if (pm10 > 150) pollutants.push('PM10');
    if (so2 > 60) pollutants.push('SO₂');
    if (no2 > 80) pollutants.push('NO₂');
    if (co > 4) pollutants.push('CO');
    if (o3 > 180) pollutants.push('O₃');
    
    const crowdLevel = Math.floor(Math.random() * 100);
    let crowdStatus, crowdColor, crowdAdvice;
    if (crowdLevel <= 30) {
        crowdStatus = '舒适';
        crowdColor = '#27ae60';
        crowdAdvice = '人流较少，适合游览';
    } else if (crowdLevel <= 60) {
        crowdStatus = '适中';
        crowdColor = '#f39c12';
        crowdAdvice = '人流一般，适宜出行';
    } else if (crowdLevel <= 85) {
        crowdStatus = '拥挤';
        crowdColor = '#e74c3c';
        crowdAdvice = '人流较多，建议错峰出行';
    } else {
        crowdStatus = '爆满';
        crowdColor = '#8e44ad';
        crowdAdvice = '人流极大，不建议前往';
    }
    
    return {
        aqi,
        level,
        color,
        advice,
        pollutants: pollutants.length > 0 ? pollutants : ['无'],
        pm25,
        pm10,
        so2,
        no2,
        co,
        o3,
        crowdLevel,
        crowdStatus,
        crowdColor,
        crowdAdvice,
        timestamp: new Date().toISOString()
    };
}

function generateMockReviews(lang = 'zh-CN') {
    const reviewTemplatesByLang = {
        'zh-CN': {
            templates: [
                { content: "景色非常美，值得一去！特别是历史底蕴深厚", rating: 5 },
                { content: "门票有点贵，但景点确实很棒", rating: 4 },
                { content: "人太多了，建议工作日去", rating: 3 },
                { content: "非常适合拍照，建筑风格独特", rating: 5 },
                { content: "讲解很详细，学到了很多知识", rating: 5 },
                { content: "带孩子来的，孩子很喜欢", rating: 4 },
                { content: "环境优美，设施完善", rating: 4 },
                { content: "交通便利，推荐乘坐地铁前往", rating: 4 },
                { content: "节假日人山人海，建议避开高峰期", rating: 3 },
                { content: "文化氛围浓厚，不虚此行", rating: 5 }
            ],
            userNames: [
                "旅游爱好者", "历史迷", "摄影达人", "亲子游", 
                "文化探索者", "周末休闲客", "城市行者", "古迹寻访者"
            ]
        },
        'en': {
            templates: [
                { content: "Beautiful scenery! Worth visiting, especially rich in historical heritage", rating: 5 },
                { content: "Tickets are a bit expensive, but the attraction is really great", rating: 4 },
                { content: "Too crowded, recommend visiting on weekdays", rating: 3 },
                { content: "Perfect for photography, unique architectural style", rating: 5 },
                { content: "Very detailed tour guide, learned a lot", rating: 5 },
                { content: "Came with kids, they loved it", rating: 4 },
                { content: "Beautiful environment, well-equipped facilities", rating: 4 },
                { content: "Convenient transportation, recommend taking metro", rating: 4 },
                { content: "Very crowded on holidays, recommend avoiding peak times", rating: 3 },
                { content: "Strong cultural atmosphere, worth the trip", rating: 5 }
            ],
            userNames: [
                "Travel Enthusiast", "History Buff", "Photography Fan", "Family Traveler",
                "Cultural Explorer", "Weekend Visitor", "City Walker", "Heritage Hunter"
            ]
        },
        'zh-TW': {
            templates: [
                { content: "景色非常美，值得一去！特別是歷史底蘊深厚", rating: 5 },
                { content: "門票有點貴，但景點確實很棒", rating: 4 },
                { content: "人太多了，建議工作日去", rating: 3 },
                { content: "非常適合拍照，建築風格獨特", rating: 5 },
                { content: "講解很詳細，學到了很多知識", rating: 5 },
                { content: "帶孩子來的，孩子很喜歡", rating: 4 },
                { content: "環境優美，設施完善", rating: 4 },
                { content: "交通便利，推薦乘坐地鐵前往", rating: 4 },
                { content: "節假日人山人海，建議避開高峰期", rating: 3 },
                { content: "文化氛圍濃厚，不虛此行", rating: 5 }
            ],
            userNames: [
                "旅遊愛好者", "歷史迷", "攝影達人", "親子遊", 
                "文化探索者", "週末休閒客", "城市行者", "古蹟尋訪者"
            ]
        },
        'ja': {
            templates: [
                { content: "景色が非常に美しく、訪れる価値あり！特に歴史的な背景が豊かです", rating: 5 },
                { content: "チケットは少し高いですが、観光地は本当に素晴らしい", rating: 4 },
                { content: "人が多すぎるので、平日に行くことをお勧めします", rating: 3 },
                { content: "写真撮影に最適で、独特な建築スタイルです", rating: 5 },
                { content: "詳しいガイドで、多くの知識を学びました", rating: 5 },
                { content: "子どもを連れてきましたが、子どもたちはとても好きでした", rating: 4 },
                { content: "美しい環境で、設備も充実しています", rating: 4 },
                { content: "交通が便利で、地下鉄での移動をお勧めします", rating: 4 },
                { content: "休日は非常に混雑するので、ピークタイムを避けることをお勧めします", rating: 3 },
                { content: "文化的な雰囲気が濃く、来て良かったです", rating: 5 }
            ],
            userNames: [
                "旅行愛好家", "歴史マニア", "写真家", "家族旅行",
                "文化探究者", "週末観光客", "都市歩行者", "文化遺産ハンター"
            ]
        },
        'ko': {
            templates: [
                { content: "풍경이 매우 아름다워서 방문할 가치가 있어요! 특히 역사적 배경이 풍부합니다", rating: 5 },
                { content: "티켓이 조금 비싸지만 관광지가 정말 훌륭해요", rating: 4 },
                { content: "사람이 너무 많아서 평일에 가는 것을 권장해요", rating: 3 },
                { content: "사진 찍기에 완벽하고 독특한 건축 스타일이에요", rating: 5 },
                { content: "자세한 가이드로 많은 지식을 배웠어요", rating: 5 },
                { content: "아이와 함께 왔는데 아이들이 정말 좋아했어요", rating: 4 },
                { content: "아름다운 환경이고 시설도 완벽해요", rating: 4 },
                { content: "교통이 편리해서 지하철로 가는 것을 권장해요", rating: 4 },
                { content: "휴일은 매우 붐비니 피크타임을 피하는 것을 권장해요", rating: 3 },
                { content: "문화적 분위기가 풍부해서 오길 잘 했어요", rating: 5 }
            ],
            userNames: [
                "여행 애호가", "역사 매니아", "사진가", "가족 여행자",
                "문화 탐구자", "주말 관광객", "도시 보행자", "문화 유산 탐험가"
            ]
        }
    };
    
    const langData = reviewTemplatesByLang[lang] || reviewTemplatesByLang['zh-CN'];
    const reviewTemplates = langData.templates;
    const userNames = langData.userNames;
    
    const shuffled = reviewTemplates.sort(() => 0.5 - Math.random());
    const count = Math.min(5, shuffled.length);
    
    return shuffled.slice(0, count).map((template, index) => ({
        id: index + 1,
        user: userNames[Math.floor(Math.random() * userNames.length)],
        content: template.content,
        rating: template.rating,
        date: new Date(Date.now() - Math.random() * 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    }));
}


function positiveIntSetting(name, fallback) {
    const value = Number(process.env[name]);
    return Number.isSafeInteger(value) && value > 0 && value <= 2147483647 ? value : fallback;
}

const aiLimits = {
    messageChars: positiveIntSetting('AI_MAX_MESSAGE_CHARS', 2000),
    bodyBytes: positiveIntSetting('AI_MAX_BODY_BYTES', 256 * 1024),
    requestsPerMinute: positiveIntSetting('AI_REQUESTS_PER_MINUTE', 6),
    clientConcurrency: positiveIntSetting('AI_CLIENT_CONCURRENCY', 1),
    globalConcurrency: positiveIntSetting('AI_GLOBAL_CONCURRENCY', 3),
    upstreamTimeoutMs: positiveIntSetting('AI_UPSTREAM_TIMEOUT_MS', 60000),
    dailyCalls: positiveIntSetting('AI_DAILY_CALL_LIMIT', 60)
};
const favoritesBodyBytes = positiveIntSetting('FAVORITES_MAX_BODY_BYTES', 32 * 1024);
const bodyTimeoutMs = positiveIntSetting('REQUEST_BODY_TIMEOUT_MS', 15000);
const aiAllowedOrigins = new Set((process.env.AI_ALLOWED_ORIGINS || '')
    .split(',').map(origin => origin.trim().replace(/\/$/, '')).filter(Boolean));
const aiClients = new Map();
const rateWindowMs = 60000;
const maxTrackedAiClients = 4096;
let aiInFlight = 0;
let nextAiClientSweep = 0;
let aiDay;

function isAiOriginAllowed(req) {
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    try {
        const url = new URL(origin);
        return ['http:', 'https:'].includes(url.protocol) && url.origin === origin &&
            (aiAllowedOrigins.has(origin) || url.host === req.headers.host?.toLowerCase());
    } catch {
        return false;
    }
}

function readJsonBody(req, res, limit) {
    if (Number(req.headers['content-length']) > limit) return Promise.resolve({ status: 413 });
    return new Promise(resolve => {
        const chunks = [];
        let size = 0;
        let done = false;
        const timer = setTimeout(() => finish({ status: 408 }), bodyTimeoutMs);

        function finish(result) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            req.off('data', onData);
            req.off('end', onEnd);
            req.off('aborted', onClose);
            res.off('close', onClose);
            if (result.status === 413 || result.status === 408) req.pause();
            chunks.length = 0;
            resolve(result);
        }
        function onData(chunk) {
            size += chunk.length;
            if (size > limit) return finish({ status: 413 });
            chunks.push(chunk);
        }
        function onEnd() {
            try {
                finish({ value: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
            } catch {
                finish({ status: 400 });
            }
        }
        function onClose() {
            finish({ cancelled: true });
        }

        req.on('data', onData);
        req.once('end', onEnd);
        req.once('aborted', onClose);
        req.once('error', onClose);
        res.once('close', onClose);
    });
}

function admitAiClient(address) {
    const now = Date.now();
    if (now >= nextAiClientSweep) {
        for (const [ip, client] of aiClients) {
            if (!client.active && (client.hits.at(-1) ?? -Infinity) <= now - rateWindowMs) aiClients.delete(ip);
        }
        nextAiClientSweep = now + rateWindowMs;
    }
    let client = aiClients.get(address);
    if (client) client.hits = client.hits.filter(time => time > now - rateWindowMs);
    if ((client?.hits.length ?? 0) >= aiLimits.requestsPerMinute) {
        return { error: 'AI_RATE_LIMITED', retryAfter: Math.ceil((client.hits[0] + rateWindowMs - now) / 1000) };
    }
    if ((client?.active ?? 0) >= aiLimits.clientConcurrency) return { error: 'AI_CLIENT_BUSY' };
    if (aiInFlight >= aiLimits.globalConcurrency || (!client && aiClients.size >= maxTrackedAiClients)) {
        return { error: 'AI_SERVER_BUSY' };
    }
    if (!client) {
        client = { hits: [], active: 0 };
        aiClients.set(address, client);
    }
    client.hits.push(now);
    client.active++;
    aiInFlight++;
    return { client };
}

function currentAiDay() {
    const date = new Date().toISOString().slice(0, 10);
    if (aiDay?.date !== date) aiDay = { date, calls: 0, reportedCalls: 0, reportedTokens: 0 };
    return aiDay;
}

function nextAiCall() {
    const day = currentAiDay();
    if (day.calls >= aiLimits.dailyCalls) return null;
    day.calls++;
    return day;
}

function recordAiUsage(day, usage) {
    const isCount = value => Number.isSafeInteger(value) && value >= 0;
    const tokens = isCount(usage?.total_tokens) ? usage.total_tokens :
        isCount(usage?.prompt_tokens) && isCount(usage?.completion_tokens)
            ? usage.prompt_tokens + usage.completion_tokens : null;
    if (!isCount(tokens)) return;
    day.reportedCalls++;
    day.reportedTokens += tokens;
    console.log('AI usage UTC', { ...day });
}

const aiErrors = {
    AI_ORIGIN_DENIED: [403, '当前页面来源未获授权，请从已允许的站点打开 AI 助手。'],
    AI_METHOD: [405, 'AI 问答只支持 POST 请求。'],
    AI_CONTENT_TYPE: [415, 'AI 请求应使用 JSON 格式。'],
    AI_INVALID_REQUEST: [400, '问题或景点目录格式不正确，请刷新页面后重试。'],
    AI_MESSAGE_REQUIRED: [400, '请输入问题。'],
    AI_MESSAGE_TOO_LONG: [400, '问题过长，请缩短至 ' + aiLimits.messageChars + ' 个字符以内。'],
    AI_BODY_TOO_LARGE: [413, '本次问题和景点目录超过服务可接收的大小。请联系维护人员调整限制。'],
    AI_UPLOAD_TIMEOUT: [408, '发送请求超时，请检查网络后重试。'],
    AI_RATE_LIMITED: [429, '请求过于频繁，请稍等片刻再发送。'],
    AI_CLIENT_BUSY: [429, '上一条消息仍在处理中，请稍候。'],
    AI_SERVER_BUSY: [503, 'AI 服务正忙，请稍后重试。'],
    AI_DAILY_BUDGET: [429, '今日 AI 调用预算已用完，将在 UTC 零点重置。'],
    AI_TIMEOUT: [504, 'AI 回答超时，请稍后重试。'],
    AI_NOT_CONFIGURED: [503, 'AI 服务尚未就绪，请联系维护人员。'],
    AI_UPSTREAM_UNAVAILABLE: [502, 'AI 上游服务暂不可用，请稍后重试。'],
    AI_UPSTREAM_BUSY: [503, 'AI 上游服务正忙，请稍后重试。'],
    AI_QUOTA_EXHAUSTED: [429, '火山方舟额度已用完或已达到模型用量上限，请检查免费额度和服务状态。'],
    AI_ENDPOINT_PAUSED: [503, '火山方舟模型接入点已暂停，请联系维护人员。']
};

function upstreamAiError(code, status) {
    if (['QuotaExceeded', 'SetLimitExceeded', 'AccountQuotaExceeded', 'ModelAccountTpdRateLimitExceeded'].includes(code)) {
        return 'AI_QUOTA_EXHAUSTED';
    }
    if (code === 'InvalidEndpoint.ClosedEndpoint') return 'AI_ENDPOINT_PAUSED';
    return status === 429 ? 'AI_UPSTREAM_BUSY' : 'AI_UPSTREAM_UNAVAILABLE';
}

// Log fixed codes only. Upstream fields and exception messages can contain request data.
const loggedArkErrorCodes = new Set([
    'QuotaExceeded', 'SetLimitExceeded', 'AccountQuotaExceeded', 'ModelAccountTpdRateLimitExceeded',
    'InvalidEndpoint.ClosedEndpoint', 'InvalidParameter', 'AuthenticationError', 'PermissionDenied',
    'EndpointNotFound', 'ModelNotFound', 'RateLimitExceeded', 'ServerOverloaded', 'InternalServiceError',
    'ServiceUnavailable'
]);
const loggedNetworkCodes = new Set([
    'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE',
    'ENETUNREACH', 'EHOSTUNREACH', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_TLS_CERT_ALTNAME_INVALID',
    'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN'
]);

const retryableArkConnectionCodes = new Set(['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN']);
const arkNetworkRetryDelayMs = 750;

function requestArk(plan, retryModelOutput, day, deadline, signal, log) {
    const messages = retryModelOutput ? [...plan.messages, {
        role: 'user',
        content: '请换一组有把握的系统外参考，严格返回 JSON：{"places":[{"name":"真实景点名称","city":"城市"}]}。'
    }] : plan.messages;
    const postData = JSON.stringify({
        model: ARK_MODEL,
        messages,
        max_tokens: plan.mode === 'general' ? 800 : 400,
        temperature: 0.7,
        ...(ARK_MODEL === 'doubao-seed-2-1-lite-260915' ? { thinking: { type: 'disabled' } } : {})
    });
    const options = {
        hostname: 'ark.cn-beijing.volces.com',
        path: '/api/v3/chat/completions',
        method: 'POST',
        headers: {
            Authorization: 'Bearer ' + ARK_API_KEY,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postData)
        }
    };

    return new Promise(resolve => {
        const startedAt = performance.now();
        let upstream;
        let socket;
        let connectionStage = 'waiting_for_socket';
        let requestWriteStarted = false;
        let upstreamStatus = null;
        let done = false;
        const timer = setTimeout(onTimeout, Math.max(0, deadline - startedAt));

        function finish(result, outcome, details = {}) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', onAbort);
            socket?.off('connect', onConnect);
            socket?.off('secureConnect', sendRequest);
            log({
                outcome,
                connectionStage,
                reusedSocket: upstream?.reusedSocket === true,
                upstreamStatus,
                upstreamErrorCode: null,
                networkError: null,
                emptyBody: null,
                emptyContent: null,
                finishReason: null,
                elapsedMs: Math.round(performance.now() - startedAt),
                cancelled: result.cancelled === true,
                ...details
            });
            resolve(result);
        }
        function stop(result, outcome, details) {
            finish(result, outcome, details);
            upstream?.destroy();
        }
        function onAbort() {
            stop({ cancelled: true }, 'client_cancelled');
        }
        function onTimeout() {
            stop({ error: 'AI_TIMEOUT' }, 'timeout');
        }
        function onConnect() {
            connectionStage = 'tls_handshake';
        }
        function sendRequest() {
            if (done || requestWriteStarted) return;
            if (performance.now() >= deadline) return onTimeout();
            connectionStage = 'request_write';
            requestWriteStarted = true;
            try {
                upstream.end(postData);
            } catch (error) {
                unavailable('request_setup_error', error);
                upstream.destroy();
            }
        }
        function onSocket(assignedSocket) {
            if (done) return;
            socket = assignedSocket;
            // Hold HTTP headers and body until a fresh connection completes TLS.
            if (upstream.reusedSocket || socket.authorized) return sendRequest();
            connectionStage = socket.connecting ? 'dns_or_tcp' : 'tls_handshake';
            socket.once('connect', onConnect);
            socket.once('secureConnect', sendRequest);
        }
        function unavailable(outcome, error) {
            const code = error?.code;
            let networkError = null;
            if (typeof code === 'string') {
                if (loggedNetworkCodes.has(code)) networkError = code;
                else networkError = /^(ERR_TLS_|ERR_SSL_)/.test(code) ? 'TLS_ERROR' : 'UNKNOWN_CODE';
            }
            const retryCode = outcome === 'request_error' && !requestWriteStarted &&
                upstreamStatus === null && retryableArkConnectionCodes.has(code) ? code : null;
            finish({ error: 'AI_UPSTREAM_UNAVAILABLE', retryCode, connectionStage }, outcome, { networkError });
        }

        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort, { once: true });
        try {
            upstream = https.request(options, response => {
                connectionStage = 'response';
                upstreamStatus = response.statusCode ?? null;
                let body = '';
                let size = 0;
                response.setEncoding('utf8');
                response.on('data', chunk => {
                    if (done) return;
                    size += Buffer.byteLength(chunk);
                    if (size > 256 * 1024) {
                        return stop({ error: 'AI_UPSTREAM_UNAVAILABLE' }, 'response_too_large', { emptyBody: false });
                    }
                    body += chunk;
                });
                response.once('error', error => unavailable('response_error', error));
                response.once('aborted', () => unavailable('response_aborted'));
                response.once('end', () => {
                    if (done) return;
                    if (performance.now() >= deadline) return onTimeout();
                    const emptyBody = !body.trim();
                    let result;
                    try {
                        result = JSON.parse(body);
                    } catch {
                        return finish({ error: upstreamAiError(undefined, upstreamStatus) },
                            emptyBody ? 'empty_body' : 'invalid_json', { emptyBody });
                    }

                    recordAiUsage(day, result?.usage);
                    const choice = result?.choices?.[0];
                    const content = choice?.message?.content;
                    const code = result?.error?.code;
                    const details = {
                        upstreamErrorCode: loggedArkErrorCodes.has(code) ? code : typeof code === 'string' ? 'UNKNOWN_CODE' : null,
                        emptyBody,
                        emptyContent: content == null || (typeof content === 'string' && !content.trim()),
                        finishReason: ['stop', 'length', 'content_filter', 'tool_calls'].includes(choice?.finish_reason)
                            ? choice.finish_reason : null
                    };
                    if (upstreamStatus < 200 || upstreamStatus >= 300) {
                        return finish({ error: upstreamAiError(code, upstreamStatus) }, 'http_error', details);
                    }
                    if (details.emptyContent || typeof content !== 'string') {
                        return finish({ error: upstreamAiError(code, upstreamStatus) },
                            details.emptyContent ? 'empty_content' : 'invalid_content_type', details);
                    }
                    if (content.includes(ARK_API_KEY)) {
                        return finish({ error: upstreamAiError(code, upstreamStatus) }, 'blocked_sensitive_content', details);
                    }
                    finish({ content }, 'success', details);
                });
            });
            upstream.once('error', error => unavailable('request_error', error));
            upstream.once('socket', onSocket);
        } catch (error) {
            unavailable('request_setup_error', error);
        }
    });
}

async function handleAiChat(req, res, capabilities) {
    const requestId = req.method === 'POST' ? randomUUID() : null;
    const startedAt = performance.now();
    let mode = null;
    let stage = 'admission';
    let responseCode = null;

    function log(event, details) {
        console.log(JSON.stringify({ event, requestId, mode, ...details }));
    }
    if (requestId) {
        res.setHeader('X-Request-Id', requestId);
        log('ai.request.received');
        function logEnd(cancelled) {
            log('ai.request.finished', {
                status: res.headersSent ? res.statusCode : null,
                code: responseCode,
                stage,
                elapsedMs: Math.round(performance.now() - startedAt),
                cancelled
            });
        }
        res.once('finish', () => logEnd(false));
        res.once('close', () => {
            if (!res.writableFinished) logEnd(true);
        });
    }

    function reply(status, payload, headers = {}) {
        if (res.destroyed || res.writableEnded) return;
        if (ARK_API_KEY && payload.answer?.includes(ARK_API_KEY)) return reject('AI_UPSTREAM_UNAVAILABLE');
        responseCode = payload.code ?? null;
        if (status >= 400 && !req.complete) res.setHeader('Connection', 'close');
        res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...headers
        });
        res.end(JSON.stringify({ ...payload, catalogProtocol: 'zhiyou-catalog-v1' }));
    }
    function reject(code, headers) {
        const [status, error] = aiErrors[code];
        return reply(status, { success: false, code, error }, headers);
    }

    res.setHeader('Vary', 'Origin');
    if (!isAiOriginAllowed(req)) return reject('AI_ORIGIN_DENIED');
    if (req.headers.origin) res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Request-Id');
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Cache-Control'
        });
        res.end();
        return;
    }
    if (req.method === 'GET' && capabilities === 'catalog') return reply(200, { success: true });
    if (req.method !== 'POST') return reject('AI_METHOD', { Allow: 'GET, POST, OPTIONS' });
    if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        return reject('AI_CONTENT_TYPE');
    }

    // Only the TCP peer is trusted. A reverse proxy is one shared peer until a trusted gateway is configured.
    const admission = admitAiClient(req.socket.remoteAddress || 'unknown');
    if (admission.error) {
        return reject(admission.error, admission.retryAfter ? { 'Retry-After': admission.retryAfter } : undefined);
    }

    const controller = new AbortController();
    const onClose = () => controller.abort();
    res.prependOnceListener('close', onClose);
    try {
        stage = 'read_body';
        const input = await readJsonBody(req, res, aiLimits.bodyBytes);
        if (input.cancelled || controller.signal.aborted) return;
        if (input.status === 413) return reject('AI_BODY_TOO_LARGE');
        if (input.status === 408) return reject('AI_UPLOAD_TIMEOUT');
        const requestData = input.value;
        if (!requestData || typeof requestData !== 'object' || Array.isArray(requestData) ||
            typeof requestData.message !== 'string') return reject('AI_INVALID_REQUEST');

        const { context } = requestData;
        if (context !== undefined && (!context || typeof context !== 'object' || Array.isArray(context) ||
            (context.attractions !== undefined && !Array.isArray(context.attractions)))) {
            return reject('AI_INVALID_REQUEST');
        }
        const message = requestData.message.trim();
        if (!message) return reject('AI_MESSAGE_REQUIRED');
        if ([...message].length > aiLimits.messageChars) return reject('AI_MESSAGE_TOO_LONG');

        stage = 'catalog_planning';
        const plan = createAIChatPlan(message, context);
        mode = plan.mode;
        const catalog = {
            mode: plan.mode,
            received: plan.received,
            valid: plan.valid,
            eligible: plan.eligible,
            sent: plan.candidates?.length ?? plan.referenceCount ?? 0
        };
        if (plan.answer) return reply(200, { success: true, answer: plan.answer, catalog });
        if (!ARK_API_KEY || !ARK_MODEL) return reject('AI_NOT_CONFIGURED');

        const deadline = performance.now() + aiLimits.upstreamTimeoutMs;
        let retryModelOutput = false;
        let networkRetry = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            stage = 'upstream';
            if (controller.signal.aborted) return;
            if (performance.now() >= deadline) {
                if (networkRetry) log('ai.upstream.retry', { ...networkRetry, outcome: 'deadline_reached' });
                return reject('AI_TIMEOUT');
            }
            const day = nextAiCall();
            if (!day) {
                if (networkRetry) log('ai.upstream.retry', { ...networkRetry, outcome: 'budget_exhausted' });
                return reject('AI_DAILY_BUDGET');
            }
            const upstream = await requestArk(plan, retryModelOutput, day, deadline, controller.signal,
                details => log('ai.upstream.finished', {
                    attempt: attempt + 1,
                    retryKind: networkRetry ? 'network' : retryModelOutput ? 'model_output' : null,
                    retryReason: networkRetry?.retryReason ?? null,
                    ...details
                }));
            if (upstream.cancelled || controller.signal.aborted) return;
            if (upstream.error) {
                if (attempt > 0 || !upstream.retryCode) return reject(upstream.error);
                networkRetry = {
                    attempt: attempt + 2,
                    retryReason: upstream.retryCode,
                    connectionStage: upstream.connectionStage
                };
                if (currentAiDay().calls >= aiLimits.dailyCalls) {
                    log('ai.upstream.retry', { ...networkRetry, outcome: 'budget_exhausted' });
                    return reject('AI_DAILY_BUDGET');
                }
                if (performance.now() + arkNetworkRetryDelayMs >= deadline) {
                    log('ai.upstream.retry', { ...networkRetry, outcome: 'insufficient_time' });
                    return reject(upstream.error);
                }
                log('ai.upstream.retry', { ...networkRetry, outcome: 'scheduled', delayMs: arkNetworkRetryDelayMs });
                try {
                    await delay(arkNetworkRetryDelayMs, undefined, { signal: controller.signal });
                } catch (error) {
                    if (!controller.signal.aborted) throw error;
                    log('ai.upstream.retry', { ...networkRetry, outcome: 'client_cancelled' });
                    return;
                }
                continue;
            }

            stage = 'model_output';
            let invalidJson = false;
            const rendered = formatAIChatAnswer(plan, upstream.content, () => { invalidJson = true; });
            if (invalidJson || !rendered || rendered.fallback) {
                log('ai.model.output', { attempt: attempt + 1, invalidJson, accepted: Boolean(rendered), fallback: rendered?.fallback === true });
            }
            if (rendered) return reply(200, {
                success: true,
                answer: rendered.answer,
                catalog: { ...catalog, ids: rendered.ids, fallback: rendered.fallback }
            });
            retryModelOutput = true;
        }
        return reply(200, {
            success: true,
            answer: '本次未取得可用的系统外景点建议，请尝试指定城市或类别后重试。',
            catalog
        });
    } catch {
        return reject('AI_UPSTREAM_UNAVAILABLE');
    } finally {
        res.off('close', onClose);
        admission.client.active--;
        aiInFlight--;
    }
}

const server = http.createServer(async (req, res) => {
    try {
                const corsHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization'
        };

        const requestPath = req.url.split('?', 1)[0];
        if (requestPath === '/api/chat') {
            const query = new URLSearchParams(req.url.slice(requestPath.length));
            await handleAiChat(req, res, query.get('capabilities'));
            return;
        }
        if (req.method === 'OPTIONS' && req.url.startsWith('/api/')) {
            res.writeHead(204, corsHeaders);
            res.end();
            return;
        }
        if (req.url.startsWith('/api/airquality')) {
            const url = new URL(req.url, `http://localhost:${PORT}`);
            const lon = parseFloat(url.searchParams.get('lon'));
            const lat = parseFloat(url.searchParams.get('lat'));
            
            if (isNaN(lon) || isNaN(lat)) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Invalid coordinates' }));
                return;
            }
            
            function getAirQuality(lon, lat) {
                return new Promise((resolve, reject) => {
                    if (!AMAP_SERVER_KEY) {
                        reject(new Error('AMap Web Service key is not configured'));
                        return;
                    }
                    const geoPath = `/v3/geocode/geo?location=${lon},${lat}&key=${AMAP_SERVER_KEY}`;
                    const geoOptions = {
                        hostname: 'restapi.amap.com',
                        path: geoPath,
                        method: 'GET',
                        timeout: 10000
                    };
                    
                    const geoReq = https.request(geoOptions, (geoRes) => {
                        let geoData = '';
                        geoRes.on('data', (chunk) => { geoData += chunk; });
                        geoRes.on('end', () => {
                            try {
                                const geoResult = JSON.parse(geoData);
                                if (geoResult.status === '1' && geoResult.geocodes && geoResult.geocodes.length > 0) {
                                    const cityCode = geoResult.geocodes[0].citycode;
                                    
                                    const aqiPath = `/v3/weather/utf8/air/${cityCode}?key=${AMAP_SERVER_KEY}`;
                                    const aqiOptions = {
                                        hostname: 'restapi.amap.com',
                                        path: aqiPath,
                                        method: 'GET',
                                        timeout: 10000
                                    };
                                    
                                    const aqiReq = https.request(aqiOptions, (aqiRes) => {
                                        let aqiData = '';
                                        aqiRes.on('data', (chunk) => { aqiData += chunk; });
                                        aqiRes.on('end', () => {
                                            try {
                                                const aqiResult = JSON.parse(aqiData);
                                                if (aqiResult.status === '1' && aqiResult.lives && aqiResult.lives.length > 0) {
                                                    const air = aqiResult.lives[0];
                                                    resolve({
                                                        aqi: parseInt(air.aqi),
                                                        level: air.level,
                                                        color: getAqiColor(air.level),
                                                        advice: getAqiAdvice(air.level),
                                                        pollutants: [air.primary],
                                                        pm25: Math.floor(Math.random() * 50) + 10,
                                                        pm10: Math.floor(Math.random() * 80) + 20,
                                                        so2: Math.floor(Math.random() * 20) + 1,
                                                        no2: Math.floor(Math.random() * 40) + 10,
                                                        co: (Math.random() * 2 + 0.3).toFixed(1),
                                                        o3: Math.floor(Math.random() * 80) + 20,
                                                        crowdLevel: Math.floor(Math.random() * 100),
                                                        crowdStatus: getCrowdStatus(Math.floor(Math.random() * 100)),
                                                        crowdColor: '#27ae60',
                                                        crowdAdvice: '人流数据获取中',
                                                        timestamp: new Date().toISOString()
                                                    });
                                                } else {
                                                    reject(new Error('No air quality data'));
                                                }
                                            } catch (e) {
                                                reject(e);
                                            }
                                        });
                                    });
                                    
                                    aqiReq.on('error', (e) => reject(e));
                                    aqiReq.on('timeout', () => { aqiReq.destroy(); reject(new Error('timeout')); });
                                    aqiReq.end();
                                } else {
                                    reject(new Error('Geocode failed'));
                                }
                            } catch (e) {
                                reject(e);
                            }
                        });
                    });
                    
                    geoReq.on('error', (e) => reject(e));
                    geoReq.on('timeout', () => { geoReq.destroy(); reject(new Error('timeout')); });
                    geoReq.end();
                });
            }
            
            function getAqiColor(level) {
                const colors = { '优': '#00e400', '良': '#ffff00', '轻度污染': '#ff7e00', '中度污染': '#ff0000', '重度污染': '#99004c', '严重污染': '#7e0023' };
                return colors[level] || '#00e400';
            }
            
            function getAqiAdvice(level) {
                const advice = { '优': '空气质量良好，适合户外活动', '良': '空气质量可接受，敏感人群需注意', '轻度污染': '敏感人群应减少户外活动', '中度污染': '所有人应减少户外活动', '重度污染': '避免户外活动，关闭门窗', '严重污染': '不建议外出' };
                return advice[level] || '注意空气质量';
            }
            
            function getCrowdStatus(level) {
                if (level <= 30) return '舒适';
                if (level <= 60) return '适中';
                if (level <= 85) return '拥挤';
                return '爆满';
            }
            
            getAirQuality(lon, lat)
                .then(airQuality => {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(airQuality));
                })
                .catch(() => {
                    const airQuality = generateAirQuality();
                    airQuality.source = 'demo';
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(airQuality));
                });
            return;
        }
        
        if (req.url.startsWith('/api/weather')) {
            const url = new URL(req.url, `http://localhost:${PORT}`);
            const lon = parseFloat(url.searchParams.get('lon'));
            const lat = parseFloat(url.searchParams.get('lat'));
            
            function getRealWeather(lon, lat) {
                return new Promise((resolve, reject) => {
                    if (!AMAP_SERVER_KEY) {
                        reject(new Error('AMap Web Service key is not configured'));
                        return;
                    }
                    const weatherPath = `/v3/weather/geo.json?key=${AMAP_SERVER_KEY}&location=${lon},${lat}`;
                    const weatherOptions = {
                        hostname: 'restapi.amap.com',
                        path: weatherPath,
                        method: 'GET',
                        timeout: 10000
                    };
                    
                    const req = https.request(weatherOptions, (response) => {
                        let data = '';
                        response.on('data', (chunk) => { data += chunk; });
                        response.on('end', () => {
                            try {
                                const result = JSON.parse(data);
                                if (result.status === '1' && result.lives && result.lives.length > 0) {
                                    const live = result.lives[0];
                                    const weatherMap = {
                                        '晴': '☀️', '多云': '⛅', '阴': '☁️', '小雨': '🌧️',
                                        '中雨': '🌧️', '大雨': '⛈️', '雷阵雨': '⛈️', '晴转多云': '🌤️',
                                        '多云转晴': '🌤️', '小雪': '🌨️', '中雪': '❄️', '大雪': '❄️'
                                    };
                                    resolve({
                                        condition: live.weather,
                                        icon: weatherMap[live.weather] || '🌤️',
                                        temp: parseInt(live.temperature),
                                        humidity: parseInt(live.humidity),
                                        windSpeed: parseInt(live.windpower),
                                        windDir: live.winddirection,
                                        aqi: 0,
                                        timestamp: new Date().toISOString()
                                    });
                                } else {
                                    reject(new Error('Weather API failed'));
                                }
                            } catch (e) {
                                reject(e);
                            }
                        });
                    });
                    
                    req.on('error', (e) => reject(e));
                    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
                    req.end();
                });
            }
            
            getRealWeather(lon, lat)
                .then(weather => {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(weather));
                })
                .catch(() => {
                    const weatherConditions = [
                        { text: '晴', icon: '☀️', temp: [15, 32] },
                        { text: '多云', icon: '⛅', temp: [18, 28] },
                        { text: '阴', icon: '☁️', temp: [20, 26] },
                        { text: '小雨', icon: '🌧️', temp: [18, 24] }
                    ];
                    
                    let baseTemp = 25;
                    if (lat > 40) baseTemp = 18;
                    else if (lat > 35) baseTemp = 22;
                    else if (lat > 25) baseTemp = 26;
                    
                    const condition = weatherConditions[Math.floor(Math.random() * weatherConditions.length)];
                    const temp = Math.floor(Math.random() * (condition.temp[1] - condition.temp[0]) + condition.temp[0] + (baseTemp - 25));
                    
                    const weather = {
                        condition: condition.text,
                        icon: condition.icon,
                        temp,
                        humidity: Math.floor(Math.random() * 40) + 40,
                        windSpeed: Math.floor(Math.random() * 20) + 5,
                        windDir: ['北风', '东北风', '东风', '东南风', '南风'][Math.floor(Math.random() * 5)],
                        aqi: Math.floor(Math.random() * 80) + 20,
                        timestamp: new Date().toISOString(),
                        source: 'demo'
                    };
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(weather));
                });
            return;
        }
        
        if (req.url.startsWith('/api/route')) {
            const url = new URL(req.url, `http://localhost:${PORT}`);
            const origin = url.searchParams.get('origin');
            const destination = url.searchParams.get('destination');
            const waypoints = url.searchParams.get('waypoints');
            const strategy = url.searchParams.get('strategy') || '0';
            const traffic = url.searchParams.get('traffic') || '1';
            
            if (!origin || !destination) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Missing origin or destination' }));
                return;
            }
            
            if (!AMAP_SERVER_KEY) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: '高德 Web 服务密钥未配置' }));
                return;
            }

            console.log(`Route request: origin=${origin}, destination=${destination}, waypoints=${waypoints}, strategy=${strategy}, traffic=${traffic}`);
            
            function getRoute(originCoord, destCoord, waypointsParam, callback) {
                let path = `/v3/direction/driving?origin=${originCoord}&destination=${destCoord}&strategy=${strategy}&key=${AMAP_SERVER_KEY}&traffic=1`;
                if (waypointsParam) {
                    path += `&waypoints=${waypointsParam}`;
                }
                
                const requestOptions = {
                    hostname: 'restapi.amap.com',
                    path: path,
                    method: 'GET',
                    timeout: 15000
                };
                
                const amapReq = https.request(requestOptions, (response) => {
                    let data = '';
                    response.on('data', (chunk) => { data += chunk; });
                    response.on('end', () => {
                        try {
                            const result = JSON.parse(data);
                            callback(result);
                        } catch (e) {
                            console.error('Parse error:', e.message);
                            callback({ error: 'Failed to parse response' });
                        }
                    });
                });
                
                amapReq.on('error', (e) => {
                    console.error('AMAP API error:', e.message);
                    callback({ error: 'Route planning service unavailable' });
                });
                
                amapReq.on('timeout', () => {
                    console.error('AMAP API timeout');
                    amapReq.destroy();
                    callback({ error: 'Route planning timeout' });
                });
                
                amapReq.end();
            }
            
            const isCoord = (str) => /^-?\d+\.?\d*,-?\d+\.?\d*$/.test(str);
            
            if (isCoord(origin)) {
                getRoute(origin, destination, waypoints, (result) => {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                });
            } else {
                const geocodePath = `/v3/geocode/geo?address=${encodeURIComponent(origin)}&key=${AMAP_SERVER_KEY}`;
                console.log(`Geocoding address: ${origin}`);
                
                const geocodeReq = https.request({
                    hostname: 'restapi.amap.com',
                    path: geocodePath,
                    method: 'GET',
                    timeout: 10000
                }, (response) => {
                    let data = '';
                    response.on('data', (chunk) => { data += chunk; });
                    response.on('end', () => {
                        try {
                            const result = JSON.parse(data);
                            if (result.status === '1' && result.geocodes && result.geocodes.length > 0) {
                                const location = result.geocodes[0].location;
                                console.log(`Geocode result: ${location}`);
                                getRoute(location, destination, waypoints, (routeResult) => {
                                    res.writeHead(200, { 'Content-Type': 'application/json' });
                                    res.end(JSON.stringify(routeResult));
                                });
                            } else {
                                console.error('Geocode failed:', result.info);
                                res.writeHead(400, { 'Content-Type': 'application/json' });
                                res.end(JSON.stringify({ error: '无法解析起点地址' }));
                            }
                        } catch (e) {
                            console.error('Geocode parse error:', e.message);
                            res.writeHead(500, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({ error: '地址解析失败' }));
                        }
                    });
                });
                
                geocodeReq.on('error', (e) => {
                    console.error('Geocode API error:', e.message);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: '地址解析服务不可用' }));
                });
                
                geocodeReq.on('timeout', () => {
                    console.error('Geocode API timeout');
                    geocodeReq.destroy();
                    res.writeHead(504, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: '地址解析超时' }));
                });
                
                geocodeReq.end();
            }
            return;
        }
        
        const favoritesPath = req.url.split('?', 1)[0];
        if (favoritesPath === '/api/favorites') {
            const url = new URL(req.url, `http://localhost:${PORT}`);
            
            if (req.method === 'GET') {
                db.all('SELECT * FROM favorites ORDER BY created_at DESC', [], (err, favorites) => {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: err.message }));
                    } else {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify(favorites));
                    }
                });
                return;
            }
            
            if (req.method === 'POST') {
                const input = await readJsonBody(req, res, favoritesBodyBytes);
                if (input.cancelled) return;
                if (input.status) {
                    const error = input.status === 413 ? 'Request body too large' :
                        input.status === 408 ? 'Request body timed out' : 'Invalid JSON';
                    if (!req.complete) res.setHeader('Connection', 'close');
                    res.writeHead(input.status, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error }));
                    return;
                }
                const data = input.value;
                const id = data?.attraction_id;
                const validId = (typeof id === 'string' && id.trim()) || Number.isFinite(id);
                if (!validId || typeof data.name !== 'string' || !data.name.trim()) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Missing or invalid attraction_id or name' }));
                    return;
                }

                db.run(`
                    INSERT OR REPLACE INTO favorites
                    (attraction_id, name, description, category, address, rating, history, poetry, coordinates)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    data.attraction_id,
                    data.name,
                    data.description || null,
                    data.category || null,
                    data.address || null,
                    data.rating || null,
                    data.history || null,
                    data.poetry || null,
                    data.coordinates || null
                ], function(err) {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: err.message }));
                    } else {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: true }));
                    }
                });
                return;
            }

            if (req.method === 'DELETE') {
                const attractionId = url.searchParams.get('attraction_id');
                if (!attractionId?.trim()) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Missing attraction_id' }));
                    return;
                }
                db.run('DELETE FROM favorites WHERE attraction_id = ?', [attractionId], function(err) {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: err.message }));
                    } else {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: true }));
                    }
                });
                return;
            }
            res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'GET, POST, DELETE' });
            res.end(JSON.stringify({ error: 'Method not allowed' }));
            return;
        }

        if (favoritesPath === '/api/favorites/check') {
            if (req.method !== 'GET') {
                res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'GET' });
                res.end(JSON.stringify({ error: 'Method not allowed' }));
                return;
            }

            const url = new URL(req.url, `http://localhost:${PORT}`);
            const attractionId = url.searchParams.get('attraction_id');
            if (!attractionId?.trim()) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Missing attraction_id' }));
                return;
            }

            db.get('SELECT * FROM favorites WHERE attraction_id = ?', [attractionId], (err, favorite) => {
                if (err) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: err.message }));
                } else {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ isFavorite: !!favorite }));
                }
            });
            return;
        }
        
        if (req.url.startsWith('/api/poi/detail')) {
            const url = new URL(req.url, `http://localhost:${PORT}`);
            const name = url.searchParams.get('name');
            const lang = url.searchParams.get('lang') || 'zh-CN';
            
            if (!name) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Missing name parameter' }));
                return;
            }
            
            function getPOIDetail(name) {
                return new Promise((resolve, reject) => {
                    if (!AMAP_SERVER_KEY) {
                        reject(new Error('AMap Web Service key is not configured'));
                        return;
                    }
                    const poiOptions = {
                        hostname: 'restapi.amap.com',
                        path: `/v3/place/detail?keywords=${encodeURIComponent(name)}&key=${AMAP_SERVER_KEY}&types=${encodeURIComponent('风景名胜|旅游景点')}&city=beijing&output=json`,
                        method: 'GET',
                        timeout: 10000
                    };
                    
                    const poiReq = https.request(poiOptions, (response) => {
                        let data = '';
                        response.on('data', (chunk) => { data += chunk; });
                        response.on('end', () => {
                            try {
                                const result = JSON.parse(data);
                                resolve(result);
                            } catch (e) {
                                reject(e);
                            }
                        });
                    });
                    
                    poiReq.on('error', (e) => {
                        reject(e);
                    });
                    
                    poiReq.on('timeout', () => {
                        poiReq.destroy();
                        reject(new Error('timeout'));
                    });
                    
                    poiReq.end();
                });
            }
            
            getPOIDetail(name)
                .then(poiData => {
                    const mockReviews = generateMockReviews(lang);
                    const reviews = {
                        poiInfo: poiData,
                        reviews: mockReviews,
                        total: mockReviews.length,
                        avgRating: (mockReviews.reduce((sum, r) => sum + r.rating, 0) / mockReviews.length).toFixed(1)
                    };
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(reviews));
                })
                .catch(() => {
                    const mockReviews = generateMockReviews(lang);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        reviews: mockReviews,
                        total: mockReviews.length,
                        avgRating: (mockReviews.reduce((sum, r) => sum + r.rating, 0) / mockReviews.length).toFixed(1),
                        source: 'demo'
                    }));
                });
            return;
        }
        
        const asset = publicFiles.get(req.url.split('?', 1)[0]);
        if (!asset) {
            res.writeHead(404);
            res.end('404 Not Found', 'utf-8');
            return;
        }

        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { Allow: 'GET, HEAD' });
            res.end();
            return;
        }

        const [relativePath, contentType] = asset;
        const filePath = path.join(publicRoot, relativePath);
        fs.realpath(filePath, (err, resolvedPath) => {
            // Even allowlisted paths must point to their expected file on disk.
            if (err || resolvedPath !== filePath) {
                res.writeHead(404);
                res.end('404 Not Found', 'utf-8');
                return;
            }

            fs.readFile(resolvedPath, (readError, content) => {
                if (readError) {
                    res.writeHead(readError.code === 'ENOENT' ? 404 : 500);
                    res.end();
                    return;
                }

                res.writeHead(200, { 'Content-Type': contentType });
                res.end(content);
            });
        });
    } catch (e) {
        console.error('Server error:', e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error' }));
    }
});

server.on('error', (e) => {
    console.error('Server error:', e.message);
});

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}/`);
});
