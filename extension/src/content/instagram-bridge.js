(() => {
  "use strict";

  // Runs in the Instagram page's MAIN world. It observes GraphQL responses only;
  // it never reads or exports cookies, authorization headers, or request tokens.
  const ATTRIBUTE = "data-ia-graphql-identity";
  const MAX_AGE_MS = 5 * 60 * 1000;
  const USERNAME_RE = /^[a-zA-Z0-9._]{1,30}$/;

  function publishFromPayload(payload) {
    try {
      const candidates = [];
      if (payload && typeof payload === "object") {
        if (payload.data) candidates.push(payload.data);
        candidates.push(payload);
      }

      for (const root of candidates) {
        const user = root?.user;
        const viewer = root?.viewer?.user;
        if (!user || !viewer) continue;

        const userId = String(user.pk ?? user.id ?? "");
        const viewerId = String(viewer.pk ?? viewer.id ?? "");
        const username = String(user.username ?? "").trim();
        if (!userId || !viewerId || userId !== viewerId || !USERNAME_RE.test(username)) continue;

        const identity = {
          userId,
          username: username.toLowerCase(),
          fullName: String(user.full_name ?? ""),
          profilePic: String(user.profile_pic_url ?? user.profile_pic_url_hd ?? ""),
          isPrivate: Boolean(user.is_private),
          isVerified: Boolean(user.is_verified),
          followerCount: Number.isFinite(Number(user.follower_count)) ? Number(user.follower_count) : null,
          followingCount: Number.isFinite(Number(user.following_count)) ? Number(user.following_count) : null,
          capturedAt: Date.now()
        };
        document.documentElement?.setAttribute(ATTRIBUTE, JSON.stringify(identity));
        return true;
      }
    } catch (_) {
      // Ignore malformed or unrelated GraphQL payloads.
    }
    return false;
  }

  function inspectResponse(response) {
    try {
      const url = response?.url || "";
      if (!url.includes("/api/graphql")) return;
      response.clone().json().then(publishFromPayload).catch(() => {});
    } catch (_) {}
  }

  // Observe fetch responses without changing the request or response consumed by Instagram.
  if (typeof window.fetch === "function") {
    const originalFetch = window.fetch;
    window.fetch = function (...args) {
      return originalFetch.apply(this, args).then((response) => {
        inspectResponse(response);
        return response;
      });
    };
  }

  // Observe XHR responses as well, for versions of Instagram that use XHR.
  if (typeof XMLHttpRequest !== "undefined") {
    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__iaGraphqlUrl = String(url || "");
      return originalOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      if (this.__iaGraphqlUrl?.includes("/api/graphql")) {
        this.addEventListener("load", function () {
          try {
            if (this.responseType === "json" && this.response) {
              publishFromPayload(this.response);
            } else if (!this.responseType || this.responseType === "text") {
              const parsed = JSON.parse(this.responseText || "null");
              publishFromPayload(parsed);
            }
          } catch (_) {}
        }, { once: true });
      }
      return originalSend.apply(this, args);
    };
  }

  // Keep the constant referenced to make the intended freshness window explicit;
  // freshness is enforced by the isolated-world reader.
  void MAX_AGE_MS;
})();
