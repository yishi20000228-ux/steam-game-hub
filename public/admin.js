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
        output.textContent = "已载入 " + config.sources.length + " 个网页采集来源配置。点击「初始化数据库并导入来源」保存 15 个来源，再单独点击「立即运行一次采集」。";
      }
    })
    .catch((error) => { output.hidden = false; output.textContent = `来源配置载入失败：${error.message}`; });
  collectButton.addEventListener("click", async () => {
    output.hidden = false; output.textContent = "正在运行采集器…"; collectButton.disabled = true;
    try {
      if (!token.value.trim()) throw new Error("请先填写管理员令牌");
      const response = await fetch("/api/admin/collect", { method: "POST", headers: { "authorization": `Bearer ${token.value}` } });
      const result = await response.json(); output.textContent = JSON.stringify(result, null, 2);
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    } catch (error) { output.textContent = `采集失败：${error.message}`; }
    finally { collectButton.disabled = false; }
  });
  button.addEventListener("click", async () => {
    output.hidden = false; output.textContent = "正在初始化数据库并导入来源…"; button.disabled = true;
    try {
      if (!token.value.trim()) throw new Error("请先填写管理员令牌");
      const payload = JSON.parse(data.value);
      const response = await fetch("/api/admin/import", { method: "POST", headers: { "content-type": "application/json", "authorization": `Bearer ${token.value}` }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      output.textContent = JSON.stringify(result, null, 2) + (Array.isArray(payload.sources) && payload.sources.length
        ? String.fromCharCode(10, 10) + "来源配置已保存。接下来请单独点击「立即运行一次采集」，避免导入请求因长时间采集而超时。"
        : "");
    } catch (error) { output.textContent = `导入失败：${error.message}`; }
    finally { button.disabled = false; }
  });
})();
