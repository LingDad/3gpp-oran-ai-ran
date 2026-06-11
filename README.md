# RAN Intel Timeline

通信标准与 AI-RAN 资讯时间线。项目分成两层：

- `docs/`：GitHub Pages 静态展示页面，只读展示、浏览器侧关键词搜索和筛选。
- 本机 Node 服务：source 管理、Hermes 定时同步、抓取、去重、生成 `docs/*.json`。

## 本机运行

```bash
npm install
npm start
```

打开：

```text
http://localhost:5173
```

本机页面可以新增 source、触发 Hermes、直接同步。

## GitHub Pages 发布

生成静态页面：

```bash
npm run export:pages
```

把仓库推到 GitHub 后，在仓库设置里启用 GitHub Pages：

- Source: Deploy from a branch
- Branch: `main`
- Folder: `/docs`

GitHub Pages 页面只读取：

- `docs/items.json`
- `docs/sources.json`
- `docs/hermes-status.json`

搜索和筛选在浏览器内完成，不依赖后端。

## Hermes

注册本机 Hermes cron：

```bash
npm run hermes:register
```

当前设计是 Hermes 每天运行同步脚本，脚本会：

1. 读取本机 `data/sources.json`
2. 抓取资讯并写入 `data/items.jsonl`
3. 导出 GitHub Pages 需要的 `docs/*.json`

手动同步：

```bash
npm run sync
npm run export:pages
```

如果需要让 GitHub Pages 自动更新到线上，还需要在同步后执行 `git add docs && git commit && git push`。
