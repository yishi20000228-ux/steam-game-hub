(() => {
  const template = { sources: [], games: [] };
  const token = document.getElementById("admin-token"), data = document.getElementById("import-json");
  const button = document.getElementById("import-button"), collectButton = document.getElementById("collect-button"), output = document.getElementById("admin-result");
  data.value = JSON.stringify(template, null, 2);
  fetch("/source-config.json", { cache: "no-store" })
    .then((response) => response.ok ? response.json() : Promise.reject(new Error("配置文件不可用")))
    .then((config) => {
      if (Array.isArray(config.sources) && config.sources.length) {
        data.value = JSON.stringify({ sources: config.sources, games: [] }, null, 2);
        output.hidden = false;
        output.textContent = "已载入 " + config.sources.length + " 个网页采集来源配置。点击「导入来源并立即采集」即可保存 15 个来源并开始首轮网页采集。";
      }
    })
    .catch(() => {});
  collectButton.addEventListener("click", async () => {
    output.hidden = false; output.textContent = "正在运行采集器…"; collectButton.disabled = true;
    try {
      const response = await fetch("/api/admin/collect", { method: "POST", headers: { "authorization": `Bearer ${token.value}` } });
      const result = await response.json(); output.textContent = JSON.stringify(result, null, 2);
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    } catch (error) { output.textContent = `采集失败：${error.message}`; }
    finally { collectButton.disabled = false; }
  });
  button.addEventListener("click", async () => {
    output.hidden = false; output.textContent = "正在导入…"; button.disabled = true;
    try {
      const payload = JSON.parse(data.value);
      const response = await fetch("/api/admin/import", { method: "POST", headers: { "content-type": "application/json", "authorization": `Bearer ${token.value}` }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      if (Array.isArray(payload.sources) && payload.sources.length) {
        output.textContent = JSON.stringify({ import: result, collection: "正在启动…" }, null, 2);
        const collectResponse = await fetch("/api/admin/collect", { method: "POST", headers: { "authorization": `Bearer ${token.value}` } });
        const collection = await collectResponse.json();
        output.textContent = JSON.stringify({ import: result, collection }, null, 2);
        if (!collectResponse.ok) throw new Error(collection.error || `采集 HTTP ${collectResponse.status}`);
      } else {
        output.textContent = JSON.stringify(result, null, 2);
      }
    } catch (error) { output.textContent = `导入失败：${error.message}`; }
    finally { button.disabled = false; }
  });
})();
