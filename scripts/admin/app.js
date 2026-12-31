// Never put the session, search text, IDs or contact details in URLs or browser storage.
(() => {
  const workspace = document.querySelector("#workspace");
  const message = document.querySelector("#message");
  let session = "";
  let timer;
  let busy = false;
  let end = 0;

  function lock(text) {
    session = "";
    clearTimeout(timer);
    workspace.replaceChildren();
    message.textContent = text;
  }

  window.addEventListener("pagehide", () => lock("再度ログインしてください。"));
  document.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.target, event.submitter));
    const key = document.querySelector("#key");
    const auth = key ? key.value.trim() : session;
    if (key) key.value = "";
    busy = true;
    message.textContent = "処理中…";
    workspace.inert = true;
    try {
      const response = await fetch("/action", {
        method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
        headers: { Authorization: "Bearer " + auth, "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (response.status === 204) return lock("ログアウトしました。端末で管理画面を終了してください。");
      const result = await response.json();
      if (result.session) {
        session = result.session;
        end = Date.now() + 60 * 60_000;
      }
      if (!response.ok) {
        if ((response.status === 401 || response.status === 503) && session) return lock(result.error);
        throw new Error(result.error);
      }
      if (!session) return;
      clearTimeout(timer);
      timer = setTimeout(() => lock("有効期限が切れました。端末で管理画面を再起動してください。"),
        Math.min(end - Date.now(), 15 * 60_000));
      // The server renders all fields as escaped React text nodes.
      workspace.innerHTML = result.page;
      message.textContent = "";
    } catch (err) {
      message.textContent = err.message || "処理を確認できません。履歴を確認してください。";
      if (session) {
        const back = document.createElement("form");
        back.method = "post";
        const button = document.createElement("button");
        button.name = "action";
        button.value = "list";
        button.textContent = "最新の一覧を確認";
        back.append(button);
        workspace.replaceChildren(back);
      }
    } finally {
      busy = false;
      workspace.inert = false;
      workspace.focus();
      window.scrollTo(0, 0);
    }
  });
})();
