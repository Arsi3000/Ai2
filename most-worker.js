/* ============================================================================
   КИБЕР-МОСТ — версия для Cloudflare Worker
   ----------------------------------------------------------------------------
   Зачем эта версия: машины может не быть под рукой, а GitHub Pages для моста
   не годится вообще — он умеет отдавать только готовые файлы и не может
   выполнить ни одной строки на сервере. Worker — это код, который живёт на
   сети Cloudflare: свой постоянный адрес, ничего не нужно держать включённым.

   Плюс: Worker выходит в интернет из европейских узлов Cloudflare, поэтому
   снимает не только CORS, но и блокировку по стране (это надо проверить
   на деле — см. /health).

   Как поставить: см. инструкцию рядом. Нужен только браузер.
   ============================================================================ */

/* Разрешённые адреса: только LLM-сервисы. Не открытый прокси. */
const ALLOW = {
    'open.bigmodel.cn': 'Zhipu',
    'api.z.ai': 'Z.ai',
    'api.deepseek.com': 'DeepSeek',
    'api.groq.com': 'Groq',
    'api.cerebras.ai': 'Cerebras',
    'api.cohere.com': 'Cohere',
    'integrate.api.nvidia.com': 'NVIDIA NIM',
    'api.openai.com': 'OpenAI',
    'generativelanguage.googleapis.com': 'Google Gemini',
    'api.anthropic.com': 'Anthropic',
    'api.mistral.ai': 'Mistral',
    'api.moonshot.ai': 'Kimi',
    'api.moonshot.cn': 'Kimi CN',
    'api.siliconflow.cn': 'SiliconFlow',
    'api.siliconflow.com': 'SiliconFlow .com',
    'dashscope-intl.aliyuncs.com': 'Qwen',
    'dashscope.aliyuncs.com': 'Qwen CN',
    'plusvibeapi.ru': 'PlusVibe',
    'gw.plusvibeapi.ru': 'PlusVibe резерв',
    'api.plusvibe.ai': 'PlusVibe',
    'api.vsegpt.ru': 'VseGPT',
    'api.proxyapi.ru': 'ProxyAPI',
    'api.aitunnel.ru': 'AITUNNEL',
    'bothub.chat': 'BotHub',
    'openai.bothub.chat': 'BotHub',
    'api.polza.ai': 'Polza',
    'api.orcarouter.ai': 'OrcaRouter',
    'api.deepinfra.com': 'DeepInfra',
    'openrouter.ai': 'OpenRouter',
    'router.requesty.ai': 'Requesty',
    'router.eu.requesty.ai': 'Requesty EU',
    'ai-gateway.vercel.sh': 'Vercel',
    'oai.endpoints.kepler.ai.cloud.ovh.net': 'OVHcloud',
    'api.cloudflare.com': 'Cloudflare',
    'text.pollinations.ai': 'Pollinations',
    'api-inference.modelscope.cn': 'ModelScope',
    'api.llm7.io': 'LLM7',
    'api.together.xyz': 'Together',
    'api.novita.ai': 'Novita',
    'api.sambanova.ai': 'SambaNova',
    'api.hyperbolic.xyz': 'Hyperbolic',
    'api.studio.nebius.com': 'Nebius',
    'api.fireworks.ai': 'Fireworks',
    'api.scaleway.ai': 'Scaleway',
    'llm.chutes.ai': 'Chutes',
    'gigachat.devices.sberbank.ru': 'GigaChat',
    'ngw.devices.sberbank.ru': 'GigaChat OAuth'
};

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Max-Age': '86400',
    'Access-Control-Expose-Headers': 'content-type, x-ratelimit-limit, x-ratelimit-remaining, retry-after'
};

function json(code, obj) {
    return new Response(JSON.stringify(obj), {
        status: code,
        headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS)
    });
}

export default {
    async fetch(request) {
        const url = new URL(request.url);

        /* preflight отвечаем сразу — именно из-за него сервисы без CORS
           и «не работают» в браузере */
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: CORS });
        }

        if (url.pathname === '/health') {
            const out = {
                ok: true,
                where: 'cloudflare-worker',
                allowed: Object.keys(ALLOW).length,
                colo: request.cf ? request.cf.colo : null,
                /* страна клиента — по ней Cloudflare выбирает узел */
                client_country: request.cf ? request.cf.country : null
            };
            /* ?geo=1 — спрашиваем у внешнего сервиса, ИЗ КАКОЙ СТРАНЫ выходит
               сам воркер. Именно это решает, пропустят ли нас OpenAI и Groq:
               им важен не адрес клиента, а адрес, с которого пришёл запрос. */
            if (url.searchParams.get('geo')) {
                try {
                    const r = await fetch('https://api.country.is/', { cf: { cacheTtl: 0 } });
                    out.egress = await r.json();
                } catch (e) {
                    out.egress = { error: String(e && e.message || e).slice(0, 120) };
                }
            }
            return json(200, out);
        }

        if (url.pathname === '/providers') {
            return json(200, Object.entries(ALLOW).map(([h, n]) => ({ host: h, name: n })));
        }

        if (url.pathname !== '/p' && url.pathname !== '/p/') {
            return json(404, { error: 'только /p, /health и /providers' });
        }

        const raw = url.searchParams.get('u');
        if (!raw) return json(400, { error: 'нужен параметр u — адрес сервиса' });

        let target;
        try { target = new URL(raw); } catch (e) { return json(400, { error: 'u не является адресом' }); }
        if (target.protocol !== 'https:') return json(400, { error: 'разрешён только https' });

        const name = ALLOW[target.hostname];
        if (!name) {
            return json(403, {
                error: 'адрес не в списке разрешённых',
                host: target.hostname,
                hint: 'список хостов — в ALLOW внутри воркера'
            });
        }

        /* заголовки: убираем то, что относится к нашему домену, остальное передаём.
           Ключ идёт транзитом — Worker его не запоминает и не пишет в лог. */
        const headers = new Headers();
        for (const [k, v] of request.headers) {
            const lk = k.toLowerCase();
            if (['host', 'origin', 'referer', 'connection', 'content-length', 'cf-connecting-ip',
                 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'x-forwarded-for', 'x-real-ip'].includes(lk)) continue;
            headers.set(k, v);
        }
        headers.set('Host', target.host);

        const init = {
            method: request.method,
            headers,
            redirect: 'follow'
        };
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            init.body = await request.arrayBuffer();
        }

        let up;
        try {
            up = await fetch(target.toString(), init);
        } catch (e) {
            return json(502, {
                error: 'сервис не ответил',
                provider: name,
                detail: String(e && e.message || e).slice(0, 200)
            });
        }

        /* ответ отдаём потоком: стриминг чата должен доходить кусками, а не целиком */
        const out = new Headers();
        for (const [k, v] of up.headers) {
            const lk = k.toLowerCase();
            if (['content-encoding', 'transfer-encoding', 'connection', 'content-length',
                 'access-control-allow-origin', 'access-control-allow-headers',
                 'access-control-allow-methods'].includes(lk)) continue;
            out.set(k, v);
        }
        for (const [k, v] of Object.entries(CORS)) out.set(k, v);
        out.set('X-Most-Provider', target.hostname);   /* только ASCII: кириллица в заголовке — ошибка */
        out.set('Cache-Control', 'no-store');

        return new Response(up.body, { status: up.status, headers: out });
    }
};
