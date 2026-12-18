# Love Book 本地开发

移动端方案、分发成本、更新和权限见[移动端发布评估](MOBILE_RELEASE.md)。

## Windows 换机清单

1. 安装 Git、Python 3.13、Poetry 2.2.1 和 Node.js 22（含 npm），与 CI 保持一致。要推送代码时，在新机登录 GitHub 并配置 Git 提交姓名和邮箱。
2. 克隆仓库，在新的工作目录中准备本地配置。

   ```powershell
   git clone https://github.com/ahappymosquito/love_book.git
   Set-Location love_book
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. 独立开发保留 `DATABASE_URL=sqlite:///./pair_events.db`，将 `MEDIA_ROOT` 设为 `./media`，清空 `SMTP_HOST`、`SMTP_USER` 和 `SMTP_PASS`。检查系统环境变量有无覆盖这些值。旧机的 `.env` 可能指向共享数据库，后端启动会执行迁移和旧数据清理，先核对目标再运行 `.\start_dev.bat --install`。
4. 如需延续本地数据，停掉旧机开发服务后，把本地 SQLite 文件和对应的 `MEDIA_ROOT` 目录一起安全转移。使用远程数据库时，另查旧机是否有仅保存在本地的上传文件。换开发机无需迁移生产数据库或服务器媒体卷。配置和凭据通过受保护的渠道单独传递，勿提交到 Git。
5. 如需从新机发布，在新机配置 GitHub CLI 和 OpenSSH，按 [部署说明](DEPLOYMENT.md) 设置 `cn-ts3`、`cn` 的访问权限。先验证 `gh auth status` 和 `python scripts/deploy_host.py check --host cn-ts3`，再停用旧机凭据。开发依赖、构建缓存和虚拟环境均可重建。

## 时间线回归检查

- `poetry run pytest tests/test_timeline_queries.py tests/test_todo_plan.py` 在 SQLite 上检查 100 条事件与 100 次见面的列表请求（每个接口至多 12 次 SELECT）、首图顺序、双方解锁以及见面改期和合并后的排期。查询次数包含鉴权，不代表线上耗时。
- 时间线仍一次读取全部事件。首页分别保留事件和见面最后一次成功的结果，加载失败提供重试，不把失败显示成空手账。
- 在 `web/` 下运行 `npm test -- src/lib/journal-export.test.ts`。HTML、PDF、长图导出遇到照片加载失败时保留占位，在完成提示里汇总缺图数量，并保留原有文件大小或分卷提醒。

## 入口脚本

- 脚本路径：仓库根目录 `start_dev.bat`
- 默认行为：直接启动后端 FastAPI 和前端 Next.js 开发服务
- 安装模式：`start_dev.bat --install`

## 启动说明

### 1. 仅启动服务

```powershell
.\start_dev.bat
```

该模式不会安装依赖，适合本地环境已经准备好的情况。

### 2. 安装依赖并启动

```powershell
.\start_dev.bat --install
```

该模式会依次执行：

1. `poetry sync --no-root --no-interaction`
2. `npm ci --no-audit --no-fund`（位于 `web/` 目录）
3. 启动后端开发服务：优先 `http://127.0.0.1:8000`；若该端口被 Windows Hyper-V 保留（`WinError 10013`），则改用 `8100` 等可用端口，并给前端设置 `NEXT_PUBLIC_API_BASE`
4. 启动前端开发服务：`http://localhost:3000`

本地后端默认 `APP_ENV=development`，`.env` 里的占位 `ADMIN_KEY`（`change-me-please`）只会在启动时打印警告，管理端仍可使用。若本地把 `APP_ENV` 设为 `production`（或用 `docker compose` 启动，Compose 默认 `production`），占位密钥会让 `/admin/*` 返回 503，需要换成真实随机密钥。

## 免登录验收

项目验收默认直达本次修改的页面。在本机环境变量或仓库根目录未跟踪的 `.env` 中配置一次 `LOVE_BOOK_PREVIEW_TOKEN`，值为指定验收账号的入口 token。这个变量只供交付验收链接时使用，无需重启服务，也不要加 `NEXT_PUBLIC_` 前缀。

使用实际运行中的前端地址，在首页的 URL 片段内传入 `token` 和 `next`。例如，11 月手账的目标路径是 `/timeline?month=2026-11`，编码后为 `%2Ftimeline%3Fmonth%3D2026-11`。首页读取参数、清理地址栏并在登录成功后跳转。含凭据的链接仅在本机私下使用，文档、提交、日志和聊天中不得写入真实值。未配置专用 token 时，已登录的浏览器可以直接访问同一来源的目标路径。

## 前端约定速查

- 已登录页面的顶部栏、主内容和桌面底边栏共用 `web/src/lib/page-width.ts` 的宽度表，三者左右边缘对齐；新页面主内容直接用 `PAGE_MAIN_WIDTH_CLASS[...]`，并在 `pageWidthForPath` 登记同一档宽度，不要另写 `max-w-*`。宽内容页（Timeline、约会计划、习惯、周期、手账导出）用 7xl，设置和事件详情用 6xl；大屏优先改成多栏或双页布局，而不是把单列拉宽。
- 顶部栏和底边栏的避让高度用 `globals.css` 中的 `--lb-header-clearance` / `--lb-nav-clearance`（已含 safe-area），浮层和吸底控件按这两个变量留空。底栏向下滚动时会自动收起，此时 `<html data-nav-hidden="true">` 把 `--lb-nav-clearance` 缩成只剩安全区；首页手账书页高度用的是不随底栏收起变化的 `--lb-book-chrome`，避免翻页时书页跳动。
- “今天”、月份分组和日期判断统一走 `web/src/lib/dates.ts`，固定按 `Asia/Shanghai` 计算，不要用浏览器本地时区直接切日期。

## 环境要求

- Poetry 2.2+ 已加入 PATH，Python 版本满足 `pyproject.toml`
- `npm` 已加入 PATH（只用于前端；后端不再依赖 Node.js）
- 前后端依赖源可正常访问

## 本地配置提示

- `/todo` 约会计划和 `/cycle` 邮件提醒都只依赖后端与数据库，不需要任何第三方地图或模型 key。周期邮件提醒在后端进程里每天 9:00 扫描，本地没配 SMTP 时只记日志、不发信。
- 本地 `DATABASE_URL` 指向服务器数据库时，图片文件仍在服务器的媒体卷里，本地会显示“没加载出来”。在 `.env` 里设 `MEDIA_REMOTE_API_BASE=https://tingle272.xyz/api`，本地缺图时就会带着当前登录 token 回源线上读取（仅非生产环境生效）。注意本地上传的新图片只写本地 `MEDIA_ROOT`，线上看不到；用线上数据库调试时尽量不要在本地上传。
- 本地测试使用 `poetry run python -m pytest`；如果 Windows 默认临时目录无权限，可传入 `--basetemp=.pytest-tmp-local`。pytest 会自己创建这个目录，不需要预先建 `.pytest-tmp/`。
- Windows 上 `WinError 10013` 表示 8000 被 Hyper-V / WinNAT 保留，不是代码权限错误。不要手工去绑 8000；重新运行 `start_dev.bat`，看窗口里打印的后端地址。手动启动可用 `poetry run python scripts/dev_backend_port.py` 查看当前可用端口。
- 生产发布不走本机 `start_dev.bat`。智能体只读 `LOVE_BOOK_SSH_HOSTS`，步骤见 [DEPLOYMENT.md](DEPLOYMENT.md)。

## 本地临时文件

浏览器验证截图、像素草稿、开发日志和一次性脚本放到仓库根目录 `tmp/`，不要写进 `app/`、`web/src/` 或 `docs/`。下列目录都已加入 `.gitignore`，用完可直接删，不要提交：

- `tmp/`：手工 QA 截图、草稿脚本、`next-dev` 日志
- `.playwright-mcp/`、`.playwright-cli/`：Playwright 页面快照和 console 日志
- `.pytest-tmp/`、`.pytest-tmp-local/`、`.pytest-tmp-*/`、`.pytest_cache/`：pytest 运行缓存
- `web/.next/`、`web/out/`、`web/*.tsbuildinfo`：前端构建缓存

`pair_events.db`、`.env`、`media/` 是本地数据和密钥，也不要提交；清理临时文件时不要删它们。
