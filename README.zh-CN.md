# TraceGuard

<p align="left">
  <a href="README.md"><b>English</b></a> | <b>简体中文</b>
</p>

一款基于 Chrome Manifest V3 规范的浏览器历史记录智能扫描与定向清理插件。支持本地优先离线库扫描、高可用备用镜像自动切换，以及可选的用户自定义 AI 智能隐私审查。

## 🚀 在浏览器中加载与调试

本插件完全兼容 Google Chrome 和 Microsoft Edge 浏览器：

1. 在浏览器中打开扩展程序管理页面：
   * **Chrome**: `chrome://extensions`
   * **Edge**: `edge://extensions`
2. 开启右上角的 **“开发者模式” (Developer mode)**。
3. 点击 **“加载已解压的扩展程序” (Load unpacked)**。
4. 选择本项目所在的根文件夹。
5. 在浏览器工具栏中点击插件图标，即可开启扫描与配置。

## ✨ 核心特性

* **智能分段检索**：使用 `chrome.history.search` API，自动分割高密度的历史时间视窗，确保海量历史记录扫描无遗漏。
* **本地离线过滤**：内置高效离线数据库，结合用户自定义过滤规则与敏感词，秒级离线识别 NSFW/成人记录。
* **高可用备用镜像 (Failover)**：针对部分网络环境下主源（jsDelivr）经常超时的问题，后台采用**顺序轮询降级队列**。主源超时后自动无感切换备用源（GitHub/GitLab），其余同库镜像自动跳过以节省带宽，保障国内稳定更新。
* **双语与防窥设计**：界面采用极简 Zinc 锌灰单色扁平设计，全局字号舒适调优，并配备了“模糊敏感信息”防窥保护开关。
* **主动白名单保护**：支持自定义始终允许的域名，防止误删学习、医学或普通学术历史。
* **大模型 AI 辅助审查**：针对本地规则库无法判定的灰色地带记录，可一键开启 AI 审查（兼容 OpenAI/DeepSeek 等任意 API 接口），支持置信度微调与隐私数据去敏感化输入。

## 📦 内置离线数据库说明

插件在运行时会加载 `data/adult-domains.json` 数据库。当前内置的快照是由 UT1 数据库成人分类、oisd NSFW 列表和 HaGeZi NSFW 列表normalized去重合并生成。

若需要更新并编译本地离线数据库，请在终端执行：

```powershell
node scripts/build-database.mjs
```

默认会使用较轻量的 `lite` 预设（仅包含 HaGeZi NSFW 列表）以缩小插件体积。您也可以选择其他预设：

```powershell
node scripts/build-database.mjs --preset=lite
node scripts/build-database.mjs --preset=balanced
node scripts/build-database.mjs --preset=full
```

* **`lite`**：仅 HaGeZi NSFW 列表（推荐，体积小）。
* **`balanced`**：HaGeZi NSFW + oisd NSFW 列表。
* **`full`**：HaGeZi NSFW + oisd NSFW + UT1 成人数据库。

该编译脚本会自动将去重、规范化后的数据及版本元信息写入 `data/adult-domains.json`。在分发打包该插件前，请务必核对上游列表的开源许可证。

## 🔒 隐私安全规范

* **本地优先**：所有的分类和历史记录分析默认完全在用户本地浏览器沙盒（`chrome.storage.local`）内运行。
* **AI 输入去敏感化**：仅向用户自行填写的 AI API 接口发送经过匿名化和安全混淆（Sanitized）的历史片段，绝不泄露完整 URL、cookies、时间戳或用户个人账号标识。
* **无自动删除**：除非用户在设置中明确授权，否则 AI 审查出的敏感结果仅做标记展示，绝不自动执行物理删除。
