var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/bundle-cKb1yN/strip-cf-connecting-ip-header.js
function stripCfConnectingIPHeader(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader.apply(null, argArray)
    ]);
  }
});

// relay.js
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Type, Accept-Ranges",
  "Access-Control-Max-Age": "86400"
};
var txt = /* @__PURE__ */ __name((s, status = 200) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS } }), "txt");
var relay_default = {
  async fetch(req, env) {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: CORS });
    const u = new URL(req.url);
    if (u.pathname === "/" || u.pathname === "")
      return txt("cockpit-relay a funcionar.");
    const m = u.pathname.match(/^\/(ws|r)\/([A-Z2-9]{6})(\/.*)?$/);
    if (!m)
      return txt("Caminho inv\xE1lido.", 404);
    const stub = env.RELAY.get(env.RELAY.idFromName(m[2]));
    const inner = new URL("https://relay" + (m[1] === "ws" ? "/ws" : "/r" + (m[3] || "/")) + u.search);
    return stub.fetch(new Request(inner, req));
  }
};
var Relay = class {
  constructor(state, env) {
    this.state = state;
    this.ws = null;
    this.pend = /* @__PURE__ */ new Map();
    this.seq = 0;
  }
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/ws")
      return this.phone(req, u);
    if (!this.ws)
      return txt("O telem\xF3vel n\xE3o est\xE1 ligado ao relay. Na app Cockpit Cast carrega em \xABLigar YouTube para o Tesla\xBB.", 503);
    const path = u.pathname.slice(2) + u.search;
    if (path === "/ping")
      return txt("ok");
    return this.forward(req, path);
  }
  async phone(req, u) {
    if (req.headers.get("Upgrade") !== "websocket")
      return txt("Esperava um WebSocket.", 426);
    const tok = u.searchParams.get("tok") || "";
    if (!/^[0-9a-f]{24}$/.test(tok))
      return txt("Token inv\xE1lido.", 400);
    const saved = await this.state.storage.get("tok");
    if (saved && saved !== tok)
      return txt("Este identificador pertence a outro telem\xF3vel.", 403);
    if (!saved)
      await this.state.storage.put("tok", tok);
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    if (this.ws) {
      try {
        this.ws.close(1e3, "substitu\xEDdo");
      } catch (e) {
      }
      this.failAll();
    }
    this.ws = server;
    server.addEventListener("message", (ev) => this.onMsg(ev.data));
    const gone = /* @__PURE__ */ __name(() => {
      if (this.ws === server) {
        this.ws = null;
        this.failAll();
      }
    }, "gone");
    server.addEventListener("close", gone);
    server.addEventListener("error", gone);
    return new Response(null, { status: 101, webSocket: client });
  }
  failAll() {
    for (const p of this.pend.values()) {
      try {
        p.fail("o telem\xF3vel desligou-se");
      } catch (e) {
      }
    }
    this.pend.clear();
  }
  onMsg(data) {
    if (typeof data === "string")
      return;
    const b = new Uint8Array(data);
    if (b.length < 5)
      return;
    const id = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0, type = b[4], body = b.subarray(5);
    const p = this.pend.get(id);
    if (!p)
      return;
    if (type === 1) {
      let h = {};
      try {
        h = JSON.parse(new TextDecoder().decode(body));
      } catch (e) {
      }
      p.head(h);
    } else if (type === 2)
      p.data(body.slice());
    else if (type === 3) {
      p.end();
      this.pend.delete(id);
    } else if (type === 4) {
      p.fail(new TextDecoder().decode(body));
      this.pend.delete(id);
    }
  }
  forward(req, path) {
    const id = this.seq = this.seq + 1 >>> 0;
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter();
    let answered = false;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!answered) {
          answered = true;
          this.pend.delete(id);
          resolve(txt("O telem\xF3vel n\xE3o respondeu a tempo.", 504));
        }
      }, 3e4);
      this.pend.set(id, {
        head: (h) => {
          if (answered)
            return;
          answered = true;
          clearTimeout(timer);
          const hd = new Headers(CORS);
          for (const [k, v] of Object.entries(h.h || {}))
            if (v != null && /^(content-type|content-length|content-range|accept-ranges|cache-control)$/i.test(k))
              hd.set(k, String(v));
          resolve(new Response(req.method === "HEAD" ? null : readable, { status: h.s || 200, headers: hd }));
        },
        data: (chunk) => {
          w.write(chunk).catch(() => {
          });
        },
        end: () => {
          w.close().catch(() => {
          });
        },
        fail: (why) => {
          if (!answered) {
            answered = true;
            clearTimeout(timer);
            resolve(txt("Falhou no telem\xF3vel: " + why, 502));
          } else
            w.abort(why).catch(() => {
            });
        }
      });
      try {
        this.ws.send(JSON.stringify({ id, m: req.method, p: path, h: { range: req.headers.get("Range") || "" } }));
      } catch (e) {
        clearTimeout(timer);
        this.pend.delete(id);
        resolve(txt("N\xE3o consegui falar com o telem\xF3vel.", 502));
      }
    });
  }
};
__name(Relay, "Relay");

// ../../../../tmp/rt/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../tmp/rt/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-cKb1yN/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = relay_default;

// ../../../../tmp/rt/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-cKb1yN/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
__name(__Facade_ScheduledController__, "__Facade_ScheduledController__");
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Relay,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=relay.js.map
