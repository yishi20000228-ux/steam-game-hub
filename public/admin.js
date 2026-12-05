(() => {
  const template = { sources: [], games: [] };
  const token = document.getElementById("admin-token"), data = document.getElementById("import-json");
  const button = document.getElementById("import-button"), collectButton = document.getElementById("collect-button"), output = document.getElementById("admin-result");
  data.value = JSON.stringify(template, null, 2);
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
      output.textContent = JSON.stringify(result, null, 2);
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    } catch (error) { output.textContent = `导入失败：${error.message}`; }
    finally { button.disabled = false; }
  });
})();
