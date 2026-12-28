# Love Book

Love Book 是给两个人共同使用的私密生活手账：把日常和见面收进一本可以翻的手账，给对方包礼物，共同记录一次约会，翻看彼此的档案和重要日子。

![Version](https://img.shields.io/badge/version-0.18.0-cc6677)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB)
![Next.js](https://img.shields.io/badge/Next.js-15-black)

## 能做什么

- **约会记录**。从底栏“约会”或“记一笔 → 记一次见面”进入。选好日期，随时补写吃住、行程、心情和照片。点“汇总进手账”后，两人的记录合成一篇，之后还可以补到同一篇。
- **找小事和那年今天**。在时间线顶栏点放大镜，跨月查标题、描述、见面名称，或翻看往年同一天。旁边的日历爱心可以查生日、整周、每百天、整月、周年、中西节日和自定义纪念日。小事详情和见面票根也能直接设为纪念日。
- **我们**。在果园草地上点选[噜噜](web/public/pets/lulu-front.png)、[撸妹](web/public/pets/huapet-pair.png)或名字，也可以用方向键切换。选中的角色会轻轻跃起，旁边的小档案同步显示昵称、生日、性格、口味和喜好。手机上档案排在角色下方。只有本人能编辑自己的资料。
- **首页纪念日**。自定义纪念日、生日、每百天、第 520 和 1314 天、周年与特别节日当天合并提醒。日历里可看规则和重看当天惊喜。详见[纪念日规则与节日扩展](docs/CELEBRATIONS.md)。
- **年度回忆录**。从手账导出页顶栏进入，选一年，每月选一张照片，写图注、跳过月份、保存共享选片，预览或生成长图。

- **时间线**。手账默认翻开最新一条记录，本月还没写时打开最近有记录的月份，按北京时间从早到晚排列，每页一件小事。手机单页，桌面左右双页。从详情返回时接着读刚才那一页。向左滑或按 → 看下一页，向右滑或按 ← 看上一页。11 月最后一条接着 12 月第一条，反向翻就按原顺序退回。也可以从月份格子直接跳到某个月。
- **送一份礼物**：送礼人选包装纸、写小提示和藏在里面的话、放最多 6 张照片，可设拆开时间。对方拆开前只看到礼盒，拆开后可留下感受、印章评分和反馈。
- **手账导出**：按全部、某个月或某次见面在线翻看，或导出 HTML、PDF、长图，可选带上照片。未解锁的内容和未拆的礼物不会被导出。
- **行程计划**。在约会页切到“行程计划”，按天安排吃、玩、住和出发前的准备。新建未来计划会邀请对方，单项打勾只更新进度。
- **共享周期日历**。记录周期，按需开启邮件提醒，预测仅供参考。
- **个人与共享内容**：私有头像、个人资料和情侣共享语录。
- **花田拾光**：未登录首页的全屏 1-bit 像素跑酷，边跑边拾花瓣，和全站 Top 3 比一比；已登录会直接进入手账。
- **可自行部署**：FastAPI + Next.js + MySQL/SQLite，生产环境使用 Docker Compose、主机 Nginx HTTPS 和媒体持久化。

## 快速开始

新电脑可按 [Windows 换机清单](docs/DEVELOPMENT.md#windows-换机清单) 准备。建议与 CI 一致，使用 Python 3.13、Poetry 2.2.1 和 Node.js 22。

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# 首次启动前核对 .env 中的 DATABASE_URL，独立开发保留默认 SQLite。
.\start_dev.bat --install
```

启动后访问：

- 前端：<http://localhost:3000>
- 后端：启动脚本会打印实际地址，优先 `http://127.0.0.1:8000`；本机 8000 被 Windows 保留时改用 `8100` 等端口
- 健康检查 / Swagger：`/health` 与 `/docs` 挂在上面打印的后端地址上（生产公网不开放 `/docs`）

依赖已安装时直接运行 `.\start_dev.bat`，不会重复安装。配置说明（包括本地连线上数据库时怎么看到线上图片）见 [本地开发文档](docs/DEVELOPMENT.md)。

## 项目结构

```text
love_book/
├─ app/                 FastAPI 后端、数据库模型与业务服务
├─ web/                 Next.js 前端
├─ tests/               后端与版本回归测试
├─ scripts/             版本校验、SSH 发布、镜像冒烟与 TLS 续期
├─ deploy/              主机 Nginx 站点、反代与安全头
├─ docs/
│  ├─ ai/               产品与设计约束，供开发者和 AI 协作使用
│  └─ audits/           带日期的历史审计记录
├─ AGENTS.md            AI 协作规范与当前业务约定
├─ CHANGELOG.md         完整版本记录
└─ VERSION              应用版本唯一真相
```

## 文档导航

| 目的 | 文档 |
| --- | --- |
| 本地启动与开发 | [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) |
| API 与鉴权 | [docs/API_REFERENCE.md](docs/API_REFERENCE.md) |
| 生产部署 | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| 备份与恢复 | [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) |
| 版本与发布 | [docs/VERSIONING.md](docs/VERSIONING.md) |
| 产品与视觉上下文 | [docs/ai/PRODUCT.md](docs/ai/PRODUCT.md)、[docs/ai/DESIGN.md](docs/ai/DESIGN.md) |
| AI 开发约定 | [AGENTS.md](AGENTS.md) |

## 版本变化

### 0.18.0 · 2026-12-19

- 两人可以分次记录约会，再把照片、行程和心情汇总到同一篇手账。
- 从“我们”查看双方档案，从首页查找往年小事、查看纪念日和节日惊喜。
- 按月选照片，为这一年做一张回忆长图。

### 0.17.0 · 2026-12-17

- 手账纸页从靠近手指的位置卷起，纸背和投影跟随触点。松手后接着翻完，短拖或取消时回落。
- 已授权系统通知的设备默认接收提醒，可在设置中关闭。
- 字体随应用提供，构建时无需连接 Google Fonts。

### 0.14.0 · 2026-11-17

- 约会计划改成日历时间网格：点空白加事，拖动换日子和时间。
- 手账书页贴合屏幕，一个月的记录分到多页往后翻。
- 底边栏在向下滚动时收起，往上滑或到页面两端时再出现。

### 0.13.0 · 2026-11-15

- 见面清单、周期邮件提醒，以及本地连线上数据库时的图片回源。
- 时间线收成一本可翻的手账，桌面放宽到双页。

### 0.12.0 · 2026-11-14

- 送礼改为包礼物、拆礼物和回应；时间线改成剪贴手账。
- 新增手账在线翻看，以及 HTML、PDF、长图导出。

更早的版本、数据库影响和完整分类见 [CHANGELOG.md](CHANGELOG.md)。

## 验证与发布

```powershell
python scripts/version.py check
poetry run python -m pytest -q --basetemp=.pytest-tmp-local
cmd /c "cd web && npm test && npm run build"
```

根目录 `VERSION` 是唯一应用版本。只有与它完全一致的 `vX.Y.Z` 标签会触发 GitHub Actions 构建前后端镜像；两套镜像先通过容器冒烟，才推送不带 `v` 的不可变镜像标签 `X.Y.Z`，随后移动便捷指针 `latest` 并创建 GitHub Release。生产固定使用 `X.Y.Z`，不跟随 `latest`。智能体打包到发布只读 `LOVE_BOOK_SSH_HOSTS`，再用 `python scripts/deploy_host.py`，更新后会核对线上 `/api/health` 的版本；生产更新器和备份程序仍安装在服务器上，不随仓库分发。详见 [版本与发布](docs/VERSIONING.md) 和 [生产部署](docs/DEPLOYMENT.md)。

## 数据安全

- `.env`、本地数据库、媒体文件、`tmp/`、Playwright 快照、测试输出和发布产物不会提交到 Git。
- 图片保存到 `MEDIA_ROOT`，数据库只保存 storage key；生产迁移时必须同时备份数据库和 `love_book_media`。
- 周期预测仅用于个人记录参考，不提供医疗诊断或避孕建议。
