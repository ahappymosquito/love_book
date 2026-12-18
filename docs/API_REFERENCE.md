# Love Book API 参考

这是一个基于 FastAPI 的后端接口项目，围绕“两位固定伴侣用户共同参与事件”的场景设计。每个事件只属于一对用户，双方都可以创建事件、发表评论和上传图片。事件创建者可以选择公开可见，或者选择“双方都提交过评论或图片后再互相可见”。

> ⚙️ **生产部署**：docker-compose + 主机 Nginx HTTPS 的说明见 [`DEPLOYMENT.md`](DEPLOYMENT.md)。真实密码只放服务器 `.env`，不提交仓库。
>
> 🗄️ **媒体存储**：图片原图和缩略图写入 `MEDIA_ROOT`，数据库只保存相对 `storage_key`；旧 `images.data` / `images.thumb_data` 记录仍可回退读取。升级前已有的 `voices` 表和媒体文件会原样保留为不可达备份，不再通过产品接口读取。
> 🏷️ **版本与镜像**：根目录 `VERSION` 是前后端唯一应用版本；普通提交只验证，只有与它一致的 `vX.Y.Z` 标签才发布同版本 GHCR 镜像。完整流程见 [`VERSIONING.md`](VERSIONING.md)。

## 双人问答、纪念日历、投票与年度回忆录

`/together` 下的接口都使用当前 Bearer 身份和当前情侣关系。未登录返回 401，已合上手账返回 410。写操作在响应前提交。首次启动通过 SQLAlchemy 新建 `question_days`、`member_cards`、`keepsakes`、`date_polls`、`year_selections` 五张表。

| 方法与路径 | 约定 |
| --- | --- |
| `GET /together/question` | 按北京时间返回 `day`、`prompt`、可空 `event_id` 和本人是否已答 `answered`。只读不生成空记录。 |
| `POST /together/question` | 提交 `day`、`text`（去除首尾空白后 1–1500 字）。同一对同一天共用一条 `mutual_submit` 事件，答案以评论保存。重复提交返回已有详情。已有问题可以补答，不允许另建历史题。`EventDetail.question_day` 标明问答日期，普通事件为 null。 |
| `GET /together/cards`、`PUT /together/cards` | 返回 `mine` 与 `partner`。PUT 仅覆盖本人卡片。`birthday` 为 `MM-DD` 或 null，`food`、`likes`、`other` 各至多 300 字，空字符串清除该项。 |
| `GET /together/days?year=2026` | 返回 1901–2099 指定年的日期列表，按日期排序。`kind` 为 `week/month/hundred/year/birthday/custom/festival`，同一天可有多条。 |
| `POST /together/days` | 传 `label`（1–60 字）和 `day`、`event_id`、`meeting_id` 三选一。同一来源只能纪念一次，重复或尚未共享返回 409。 |
| `PATCH /together/days/{id}`、`DELETE /together/days/{id}` | 更改自定义纪念日的 `label` 或取消纪念，均返回 204。原记录保留。发生日或见面开始日变更时更新纪念日。原记录重新锁定时隐藏，删除时解除关联并移除对应纪念日。 |
| `GET /together/poll`、`POST /together/poll` | 每对同时一份投票，无活动投票返回 null。POST 的 `options` 为 2–8 个不同日期范围，每项含 `started_on`、`ended_on`，可以同日。 |
| `POST /together/poll/options`、`PUT /together/poll` | 加日期传 `revision` 和日期范围。投票传 `revision`、从零开始的原始 `index`、`choice`（`yes/maybe/no`）。返回双方按原顺序排列的 `mine`、`partner`，未选为 null。 |
| `POST /together/poll/confirm`、`DELETE /together/poll/{revision}` | 确认传 `revision`、`title` 和原候选起止日。仅共同同意且尚未过期的日期可确认。消费投票和创建见面一次提交，复用合并和邀请规则。DELETE 直接结束投票。过期版本返回 409。 |
| `GET /together/yearbook/{year}`、`PUT /together/yearbook/{year}` | GET 返回年度照片候选 `journal`、`revision` 和 `picks`。PUT 提交后两项，首次版本为 null。按 `YYYY-MM` 保存 `image_id` 与 `caption`（至多 100 字），图片为 null 时跳过该月。版本冲突 409，照片已不可见、跨月或跨情侣引用 422。 |

**日历口径**　在一起当天为第 1 天，每第 100 天及 520、1314 天标记。满 7 天为一周，同月日满周年。2 月 29 日的生日和周年在平年落到 2 月 28 日。生日只存公历月日。固定节日、母亲节、父亲节、感恩节及农历节日均本地计算。农历和节气使用 [lunar-python](https://pypi.org/project/lunar-python/)，包含春节、除夕、元宵、清明、端午、七夕、中秋、重阳、冬至等。节日标记不代表调休安排。现有 `/auth/anniversary` 在当天合并纪念日、生日与节日文案，外部节假日服务失败仍可读取本地日历。

**翻看与导出**　时间线放大镜使用现有事件摘要在内存中查标题、描述和见面名，可筛选见面或有照片的记录。往年同日按北京时间取发生日，缺失回退创建日。搜索、往年回顾和年度选片都排除未解锁小事和未拆礼物。年度选片沿用 `/journal` 每次最多 2000 条的限制，首选每月第一张可见照片，保存和导出时重新核对权限。预览及长图复用手账渲染器，图片缺失显示占位。

## 设备通知

以下接口均要求 Bearer 登录。每台设备单独选择是否订阅，通知正文不含用户内容。

- `GET /push/key` 返回 VAPID 公钥 `public_key`。首次访问时自动在持久卷内生成签名密钥。
- `PUT /push/subscription` 接收系统提供的 `endpoint`、`p256dh`、`auth`，按端点绑定本人及本次会话。成功返回 204。
- `DELETE /push/subscription` 接收 `endpoint`，只移除本人订阅，返回 204。
- `POST /push/test` 接收 `endpoint`，仅正式环境向本人当前会话已绑定的设备发送一条测试提醒。204 表示推送服务已接收。

## 功能概览

- 管理端一次创建一对用户，并返回两个入口 token，支持默认永久有效或指定过期时间。
- 用户可在已登录状态设置唯一登录名和安全密码，密码登录会签发 90 天有效的随机 Bearer 会话；邮件和入口链接继续使用原入口 token。
- 任意一方可在设置里合上当前 pair 并留下一句话；合上后双方无法再进手账，时间线、媒体和 pair 内容保留，下一次登录只看到那句话。
- 普通接口使用 `Authorization: Bearer <token>` 鉴权，每个 token 直接代表一个用户身份和确定的 pair 关系。
- 未登录首页提供 1-bit 像素「花田拾光」与匿名全站 Top 3 排行榜；无 token 先看到开始菜单，有 token 直接进入手账。首页底部居中展示备案号「浙ICP备2025205478号-2」，链接到 https://beian.miit.gov.cn/ 。分数含路程、拾光和连击加成，达到入榜门槛后可留下 1–12 字符的 Unicode 名字。
- 两位用户都可以创建事件、提交评论、上传图片，并对可见留言添加点赞 / 倒赞 reaction。
- 线下见面使用内部 `meeting_sessions` 作为真实见面次数统计单位，并以 `started_on / ended_on` 保存包含首尾整天的北京时间范围；范围内双方事件自动归类，标记范围外事件时自动建立同名单日见面。双方点击见面标题可同时编辑标题与日期范围，重叠范围自动合并并保留较早标题，也可取消整个见面；不再提供加号或手动归入流程，事件内容权限保持不变。
- 任意一方可给对方包一份礼物：选包装纸、写小提示和藏在里面的话、放最多 6 张照片，可设拆开时间。拆开前收礼人只看到礼盒、小提示和送礼人；拆开后收礼人可留下感受、印章评分和反馈。
- 约会计划按 pair 共享：定好见面日子后发邮件请对方一起排，事项分为吃 / 玩 / 住 / 准备，可排到见面里某一天的某个时段；任意一方点一下即完成，完成后一键写进手账生成时间线事件。
- 周期页可开启邮件提醒：由开启的人选择发给对方或自己、提前几天，每个预测周期只在早上发一封。
- 双方可通过 `GET /journal` 取得全部、日期范围或某次见面的手账数据，前端据此在线翻看或导出 HTML / PDF / 长图。
- 事件、内容和留言 reaction 写接口会在响应返回前完成数据库提交，前端创建、评论或点 reaction 后可以立即刷新详情。
- 只有 pair 内的两位用户能访问该 pair 的事件和内容。
- 支持两种事件可见模式：
  - `public`: 事件下评论 / 图片提交后立即对双方可见。
  - `mutual_submit`: 双方各自至少提交过一条评论或图片后，双方才能看到全部内容。

## 项目结构

```text
app/
  main.py                 FastAPI 应用入口
  models.py               SQLAlchemy 数据模型
  schemas.py              Pydantic 请求/响应模型
  services.py             可见性、权限、礼物遮罩和内容过滤逻辑
  journal.py              手账导出：范围选择、按北京时间分月、未解锁内容遮罩
  storage.py              本地图片媒体存储 key、路径校验和读写
  media_remote.py         本地开发缺图时回源 MEDIA_REMOTE_API_BASE（生产不启用）
  cycle_reminders.py      周期邮件提醒设置、每日扫描和按预测周期去重
  core/
    config.py             环境配置
    database.py           数据库连接和建表
  api/
    dependencies.py       管理密钥和 Bearer token 鉴权
    routes/
      admin_auth.py       管理密钥校验接口
      admin.py            管理接口入口（pair、登录记录）
      auth.py             当前用户、密码登录与安全凭据接口
      game.py             匿名跑酷排行榜接口
      quotes.py           情侣共享本地语录库接口
      events.py           事件、包礼物 / 拆礼物 / 收礼回应接口
      meeting_sessions.py 共享见面标题/日期范围编辑、合并和取消接口
      journal.py          手账导出数据接口（GET /journal）
      contents.py         评论、留言 reaction、图片和内容接口
      habits.py           每日习惯接口
      cycles.py           周期日历与邮件提醒设置接口
      todos.py            约会计划、写进手账与图片接口
      love_receipts.py    旧回执只读接口
      users.py            私有头像下载
    image_uploads.py      图片上传落盘与提交失败时的文件清理
  security_credentials.py 登录名规范化、Argon2id 哈希与登录冷却
tests/
  test_api.py             核心接口测试
deploy/
  nginx/                  主机 Nginx 站点、反代、TLS 与安全头片段
scripts/
  version.py              同步并校验统一应用版本
  deploy_host.py          按 LOVE_BOOK_SSH_HOSTS 做打包检查和生产发布
  ci_smoke_image.sh       发布前镜像冒烟
.env.example                  含 LOVE_BOOK_SSH_HOSTS
VERSION                       前后端唯一应用版本
CHANGELOG.md                  未发布与正式发布变更记录
pyproject.toml / poetry.lock  后端直接依赖与完整锁文件
```

## 安装依赖

```powershell
poetry sync --no-root
```

项目使用 Poetry 2.2+ 锁定后端依赖；前端在 `web/` 下执行 `npm ci`。

## 配置项

应用启动时会读取项目根目录下的 `.env` 文件。真实系统环境变量仍然可以覆盖 `.env` 中的同名配置，适合线上部署时使用。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./pair_events.db` | 数据库连接地址。默认使用当前目录下的 SQLite 文件。 |
| `ADMIN_KEY` | `change-me` | 管理接口密钥，请求管理接口时放在 `X-Admin-Key` 请求头中。 |
| `APP_ENV` | `development` | 设为 `production`（Docker Compose 默认）时，空或占位 `ADMIN_KEY`（`change-me`、`change-me-please`）会让 `/admin/*` 与 `/admin/auth` 返回 `503`；非生产环境只在启动时警告。 |
| `MAX_IMAGE_BYTES` | `10485760` | 单张图片文件最大字节数，默认 10MB。 |
| `MEDIA_ROOT` | `/app/media` | 图片原图和缩略图的本地媒体根目录；Docker 中由 `love_book_media` volume 持久化。 |
| `MEDIA_STORAGE` | `local` | 当前图片存储后端，现阶段固定使用本地文件。 |
| `MEDIA_REMOTE_API_BASE` | 空 | 仅非生产环境生效：本地 `MEDIA_ROOT` 找不到图片文件时，带着当前请求的 Bearer token 回源这个线上 API 地址（如 `https://tingle272.xyz/api`）读取同一张图。`APP_ENV=production` 时忽略。 |

图片缩略图由 Pillow 生成。

开发环境可以先复制示例文件：

```powershell
Copy-Item .env.example .env
```

然后编辑 `.env`：

```env
ADMIN_KEY=your-admin-key
DATABASE_URL=sqlite:///./pair_events.db
MAX_IMAGE_BYTES=10485760
MEDIA_ROOT=/app/media
MEDIA_STORAGE=local
```

## 启动服务

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

本机一键启动请用 `start_dev.bat`。Windows 上 8000 可能被 Hyper-V 保留并报 `WinError 10013`，脚本会改用可用端口（常见为 8100）并同步前端。手动启动可先运行 `poetry run python scripts/dev_backend_port.py`。

启动后可以访问：

- Swagger 文档：`http://127.0.0.1:<端口>/docs`
- OpenAPI JSON：`http://127.0.0.1:<端口>/openapi.json`

生产 Nginx 对公网的 `/docs`、`/redoc`、`/openapi.json`（含 `/api/` 前缀）返回 404，需要时通过 SSH 隧道访问服务器本机 `127.0.0.1:8000/docs`。

应用启动时会自动创建数据库表。v1 暂未接入 Alembic 迁移。

## 前端启动（`web/`）

仓库内 `web/` 目录是一个独立的 Next.js (App Router) + TypeScript + Tailwind 工程，作为这个 API 的官方前端。详见 [`web/README.md`](../web/README.md)。

```powershell
cd web
npm install
npm run dev
```

默认访问 http://localhost:3000 。前端通过 `NEXT_PUBLIC_API_BASE`（未设置时回落 `http://127.0.0.1:8000`）调用本后端，**需要同时启动后端的 `uvicorn`**。`start_dev.bat` 会按实际后端端口写入该变量。

页面：

- `/` 登录页（无 token 时全视口 1-bit 像素「花田拾光」加开始弹窗；桌面按住跳得更高 / 移动端左侧按住下蹲与右侧点按跳跃；晨昏光景、拾光计分、小心心、匿名 Top 3；登录在菜单内；支持安全密码、手动 token，以及 `?token=` / `#token=` 自动进入 `/timeline`；底部居中展示备案号「浙ICP备2025205478号-2」，链接到 https://beian.miit.gov.cn/ ）
- `/admin` 管理控制台（先用 `ADMIN_KEY` 验证身份，然后创建配对 / 复制 token / 复制入口链接；入口链接按当前浏览器 origin 动态生成，复制失败会自动降级到隐藏文本框复制）
- `/timeline` 事件列表首页（单列精选语录、全部 / 见面分段、见面标题与日期范围弹窗编辑、月份分组、静态空状态和底边栏导航）
- `/timeline/[id]` 事件详情（创建者可原地编辑标题、描述、发生时间和可见方式；日历爱心可创建见面或打开所属见面编辑窗口；评论 / 图片混排，底部输入栏支持文字和相册）
- `/me` 我的页面（当前用户头像、用户名、邮箱、共享语录和安全密码管理）
- `/create` 新建事件
- `/todo` 约会计划（下一次见面倒计时与准备进度、按天排的时间网格日程、还没排时间的吃 / 玩 / 住、出发前要准备、上次没赶上的、一起做过的折叠列表；点一下完成，完成后“写进手账”直接跳到新事件；详情可改标题、分类、所属见面、哪一天几点、描述、留言和照片）
- `/cycle` 周期日历 Dashboard（月 / 周 / 列表视图、筛选、首页提醒天数、邮件提醒设置和移动端详情面板）

## 前端设计上下文

- 产品默认按 [`PRODUCT.md`](ai/PRODUCT.md) 和 [`DESIGN.md`](ai/DESIGN.md) 的 product register 执行，目标气质为“温暖、可爱、舒服、可信”。
- 当前视觉基线是柔和恋爱手账型产品 UI：低饱和玫瑰主操作、暖桃重点、鼠尾草薄荷正向状态、奶油色可读面板。
- 前端避免晃眼高饱和色、清冷灰后台、装饰玻璃拟态、渐变文字和低对比彩色文本。登录页用 1-bit 像素 Canvas 2D「花田拾光」承担陪伴感，Timeline 首页不展示动态小狗，以实体语录内容层和静态空状态保持阅读安静；前端不再依赖 Three.js。

token 分发链接形如 `http://localhost:3000/?token=xxx` 或 `https://tingle272.xyz/?token=xxx`；管理端会按当前访问域名和协议动态生成，链接本身携带身份凭据，请只通过可信渠道发送。

## 鉴权说明

### 管理接口鉴权

管理接口需要请求头：

```http
X-Admin-Key: your-admin-key
```

如果缺失或错误，会返回 `403`。生产环境（`APP_ENV=production`）未配置真实 `ADMIN_KEY` 时，所有管理接口返回 `503`。

### 普通接口鉴权

普通业务接口需要请求头：

```http
Authorization: Bearer <token>
```

入口 token 由管理接口生成，默认永久有效；创建 pair 时也可以指定统一的过期时间。用户还可用安全密码换取 90 天有效的随机 Bearer 会话。重置安全密码会撤销该用户此前全部密码会话并签发新会话，不影响入口 token、邮件链接或历史免登录链接。过期或已撤销 token 返回 `401`。

## 核心可见性规则

### `public`

事件下任意评论或图片一旦提交，pair 内双方都能看到。

可见留言支持点赞 / 倒赞 reaction。每个用户对同一留言最多保留一个 reaction，切换到另一个表情会替换原表情，再次点击已选表情会取消；reaction 只在留言下方显示表情和数量，不会触发邮件通知，也不会改变提交状态。桌面端鼠标移入留言显示 reaction 操作条，并保留从留言气泡移动到按钮的 hover 桥接区域；移动端长按留言打开底部表情选择。

### `mutual_submit`

只要某个用户提交过评论或图片，就算该用户“已提交”。旧语音记录不参与该状态。

示例：

| 用户 A | 用户 B | 是否解锁 |
| --- | --- | --- |
| 未提交 | 未提交 | 否 |
| 提交评论 | 未提交 | 否 |
| 上传图片 | 未提交 | 否 |
| 上传图片 | 提交评论 | 是 |
| 提交评论 | 提交评论 | 是 |

未解锁时：

- 当前用户只能看到自己提交的评论和图片。
- 当前用户能看到 `counterpart_submitted` 状态，但看不到对方具体内容。
- 对方图片文件下载接口会返回 `403`。
- 邮件通知只提示有新事件或新评论，并提供详情入口；不会展示事件标题、描述或评论正文。

解锁后：

- 双方都能看到事件下全部评论和图片。
- 双方都能下载可见的图片文件。
- 邮件通知可以展示已解锁事件标题、摘要和评论正文。

## 接口文档

下面示例默认服务地址为 `http://127.0.0.1:8000`。

### 接口总览

下表按 `app/main.py` 与 `app/api/routes/*.py` 中当前注册的全部路由整理。

| 分组 | 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- | --- |
| system | GET | `/health` | 无 | 返回 `status`、应用 `version` 与构建 `git_sha` |
| admin | POST | `/admin/auth` | 无 | 校验管理密钥，前端登录管理页用 |
| admin | POST | `/admin/pairs` | `X-Admin-Key` | 创建一对用户并签发两个 token，可选过期时间 |
| admin | GET | `/admin/pairs` | `X-Admin-Key` | 列出全部配对及其 token |
| admin | PATCH | `/admin/pairs/{pair_id}` | `X-Admin-Key` | 修改双方邮箱和情侣日期 `love_started_on` |
| admin | GET | `/admin/login-logs` | `X-Admin-Key` | 登录记录，`limit` 默认 200、上限 500，可按 `user_id` 过滤 |
| auth | POST | `/auth/login/password` | 无 | 使用登录名和安全密码换取 90 天 Bearer 会话 |
| auth | GET | `/auth/me` | `Bearer` | 获取当前用户、对方、pair_id |
| auth | PATCH | `/auth/me` | `Bearer` | 修改自己的昵称、邮箱或 emoji 头像 |
| auth | GET | `/auth/anniversary` | `Bearer` | 首页纪念日、节日与普通日语录 |
| auth | GET | `/auth/me/security-password` | `Bearer` | 获取当前用户安全密码配置状态 |
| auth | PUT | `/auth/me/security-password` | `Bearer` | 设置或重置登录名和安全密码，返回新会话 |
| auth | POST | `/auth/me/dissolve` | `Bearer` | 合上当前 pair，可选留一句话；内容保留，双方无法再进手账 |
| auth | POST | `/auth/me/avatar` | `Bearer` | 上传自己的图片头像（multipart） |
| auth | DELETE | `/auth/me/avatar` | `Bearer` | 清除自己的图片头像，回退 emoji/首字 |
| auth | POST | `/auth/login-record` | `Bearer` | 记录一次登录（IP、UA、语言），返回 201 |
| users | GET | `/users/{user_id}/avatar` | `Bearer` 或 `X-Admin-Key` | 下载私有图片头像，同 pair 或管理员可读 |
| quotes | GET | `/quotes` | `Bearer` | 当前 pair 的共享语录列表 |
| quotes | GET | `/quotes/sample` | `Bearer` | 批量随机取话语（如 `?limit=5`），不调用外部节假日服务 |
| quotes | GET | `/quotes/defaults` | `Bearer` | 只读默认语录，不混入 pair 自定义语录 |
| quotes | POST | `/quotes` | `Bearer` | 添加一条共享语录 |
| quotes | DELETE | `/quotes/{quote_id}` | `Bearer` | 删除当前 pair 的共享语录 |
| game | GET | `/game/leaderboard` | 无 | 匿名读取全站跑酷 Top 3 和入榜门槛 |
| game | POST | `/game/leaderboard` | 无 | 匿名提交名字和成绩，返回是否入榜及最新榜单 |
| events | POST | `/events` | `Bearer` | 创建事件（不接受 `event_kind=gift`） |
| events | POST | `/events/gifts/wrap` | `Bearer` | 给对方包一份礼物（multipart，可带照片） |
| events | POST | `/events/{event_id}/gift/open` | `Bearer` | 收礼人拆开礼物，幂等 |
| events | PUT | `/events/{event_id}/gift/response` | `Bearer` | 收礼人写回应：感受、评分、反馈 |
| events | GET | `/events` | `Bearer` | 当前 pair 的事件列表，批量计算提交状态、首图、照片数和见面时间，不读取照片二进制内容 |
| events | GET | `/events/{event_id}` | `Bearer` | 事件详情（含已可见内容） |
| events | PATCH | `/events/{event_id}` | `Bearer` | 修改事件，仅创建者；礼物只能在拆开前改 |
| journal | GET | `/journal` | `Bearer` | 手账导出数据（`scope` / `start` / `end` / `meeting_id`） |
| events | DELETE | `/events/{event_id}` | `Bearer` | 删除事件，仅创建者 |
| meeting-sessions | GET | `/meeting-sessions` | `Bearer` | 当前 pair 的见面列表 |
| meeting-sessions | POST | `/meeting-sessions` | `Bearer` | 创建见面日期范围，重叠时自动合并；新建且未结束的见面会邮件请对方一起排计划 |
| meeting-sessions | PATCH | `/meeting-sessions/{session_id}` | `Bearer` | 双方可改标题与日期。改期后按合并后的最终日期范围清空越界事项的日期和起止时间，保留事项所属见面及内容 |
| meeting-sessions | DELETE | `/meeting-sessions/{session_id}` | `Bearer` | 取消整个见面并重新归类事件 |
| contents | POST | `/events/{event_id}/comments` | `Bearer` | 提交评论 |
| contents | PUT | `/comments/{comment_id}/reaction` | `Bearer` | 设置或替换当前用户对留言的点赞 / 倒赞 |
| contents | DELETE | `/comments/{comment_id}/reaction` | `Bearer` | 取消当前用户对留言的 reaction |
| contents | POST | `/events/{event_id}/images` | `Bearer` | 上传图片（multipart） |
| contents | GET | `/events/{event_id}/contents` | `Bearer` | 按可见规则过滤后的内容列表 |
| contents | GET | `/images/{image_id}/file` | `Bearer` | 下载图片文件 |
| contents | GET | `/images/{image_id}/thumb` | `Bearer` | 下载图片缩略图 |
| habits | GET | `/habits/dashboard` | `Bearer` | 区间内双方习惯与打卡（`start` / `end`） |
| habits | POST | `/habits/tasks` | `Bearer` | 新增自己的习惯 |
| habits | PATCH | `/habits/tasks/{task_id}` | `Bearer` | 修改自己习惯的标题 / 颜色 |
| habits | DELETE | `/habits/tasks/{task_id}` | `Bearer` | 停用自己的习惯 |
| habits | POST | `/habits/tasks/{task_id}/toggle` | `Bearer` | 对指定日期完成 / 取消 |
| cycles | GET | `/cycles/dashboard` | `Bearer` | 区间记录、预测与统计（`start` / `end`） |
| cycles | PUT | `/cycles/logs/{day}` | `Bearer` | 保存单日记录 |
| cycles | PUT | `/cycles/logs/{day}/dashboard` | `Bearer` | 保存单日记录并返回重算后的 dashboard |
| cycles | DELETE | `/cycles/logs/{day}` | `Bearer` | 删除单日记录 |
| cycles | GET | `/cycles/reminder` | `Bearer` | 读取 pair 共享的周期邮件提醒设置和下一封预计日期 |
| cycles | PUT | `/cycles/reminder` | `Bearer` | 开关提醒、选择收件人（pair 双方之一）和提前天数（1-7） |
| todos | GET | `/todos/plan` | `Bearer` | 约会计划：今天、焦点见面、相关见面和全部未归档事项 |
| todos | POST | `/todos/items` | `Bearer` | 新建事项，可直接挂到某次见面并排到某天某个时段 |
| todos | GET | `/todos/items/{item_id}` | `Bearer` | 事项详情（留言、照片） |
| todos | PATCH | `/todos/items/{item_id}` | `Bearer` | 修改标题、描述、分类、所属见面（显式 `null` 解除）、排期、完成状态 |
| todos | DELETE | `/todos/items/{item_id}` | `Bearer` | 删除事项并清理照片文件 |
| todos | POST | `/todos/items/{item_id}/journal` | `Bearer` | 把已完成事项写进手账，忽略见面范围外的旧排期，沿用完成时间或见面末日规则。重复请求复用已有事件，未完成返回 409 |
| todos | POST | `/todos/items/{item_id}/comments` | `Bearer` | 留言（不影响完成状态） |
| todos | POST | `/todos/items/{item_id}/images` | `Bearer` | 上传照片（multipart） |
| todos | GET | `/todo-images/{image_id}/file` | `Bearer` | 下载 todo 原图 |
| todos | GET | `/todo-images/{image_id}/thumb` | `Bearer` | 下载 todo 缩略图 |
| todos | DELETE | `/todo-images/{image_id}` | `Bearer` | 删除 todo 图片并尽力清理文件 |
| love-receipts | GET | `/love-receipts` | `Bearer` | 旧回执只读列表（历史跳转用） |
| love-receipts | GET | `/love-receipts/{receipt_id}` | `Bearer` | 旧回执只读详情 |
| love-receipts | POST | `/love-receipts` | `Bearer` | 已停用，固定返回 410 |
| love-receipts | PATCH | `/love-receipts/{receipt_id}/status` | `Bearer` | 已停用，固定返回 410 |
| love-receipts | POST | `/love-receipts/{receipt_id}/receipt` | `Bearer` | 已停用，固定返回 410 |
| love-receipts | GET | `/love-receipt-images/{image_id}/file` | `Bearer` | 旧回执原图 |
| love-receipts | GET | `/love-receipt-images/{image_id}/thumb` | `Bearer` | 旧回执缩略图 |

错误响应的 `detail` 多为面向用户的简短中文说明，不再包含上游异常文本；具体异常只写入服务端日志。

### 1. 校验管理密钥

`POST /admin/auth`

用于前端管理页校验输入的密钥。无需任何请求头。

请求体：

```json
{
  "admin_key": "your-admin-key"
}
```

成功响应：

```json
{ "ok": true }
```

密钥错误返回 `401`。

### 2. 创建 pair 并生成两个 token

`POST /admin/pairs`

请求头：

```http
X-Admin-Key: your-admin-key
```

请求体：

```json
{
  "user_a_display_name": "Alice",
  "user_b_display_name": "Bob",
  "user_a_avatar": "🐶",
  "user_b_avatar": "🐱",
  "token_expires_at": "2026-05-06T12:00:00Z"
}
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `user_a_display_name` | 是 | 用户 A 昵称，1 到 100 字符。 |
| `user_b_display_name` | 是 | 用户 B 昵称，1 到 100 字符。 |
| `user_a_avatar` | 否 | 用户 A 头像（emoji 或短字符串），最长 64。 |
| `user_b_avatar` | 否 | 用户 B 头像（emoji 或短字符串），最长 64。 |
| `token_expires_at` | 否 | 两个 token 的统一过期时间，ISO 8601 格式。省略或传 `null` 表示永久有效；传过去时间会返回 `422`。 |

成功响应：

```json
{
  "pair_id": 1,
  "user_a": {
    "id": 1,
    "display_name": "Alice",
    "avatar": "🐶",
    "avatar_has_image": false,
    "avatar_updated_at": null,
    "created_at": "2026-04-29T12:00:00Z"
  },
  "user_b": {
    "id": 2,
    "display_name": "Bob",
    "avatar": "🐱",
    "avatar_has_image": false,
    "avatar_updated_at": null,
    "created_at": "2026-04-29T12:00:00Z"
  },
  "user_a_token": "token-for-alice",
  "user_b_token": "token-for-bob",
  "user_a_token_expires_at": "2026-05-06T12:00:00Z",
  "user_b_token_expires_at": "2026-05-06T12:00:00Z"
}
```

curl 示例：

```bash
curl -X POST "http://127.0.0.1:8000/admin/pairs" \
  -H "X-Admin-Key: your-admin-key" \
  -H "Content-Type: application/json" \
  -d '{"user_a_display_name":"Alice","user_b_display_name":"Bob"}'
```

### 3. 列出所有 pair

`GET /admin/pairs`

请求头：

```http
X-Admin-Key: your-admin-key
```

成功响应是数组，每一项格式与上一节的 `PairCreated` 相同，并额外包含 `created_at`：

```json
[
  {
    "pair_id": 1,
    "user_a": { "id": 1, "display_name": "Alice", "avatar": "🐶", "avatar_has_image": false, "avatar_updated_at": null, "created_at": "2026-04-29T12:00:00Z" },
    "user_b": { "id": 2, "display_name": "Bob", "avatar": "🐱", "avatar_has_image": false, "avatar_updated_at": null, "created_at": "2026-04-29T12:00:00Z" },
    "user_a_token": "token-for-alice",
    "user_b_token": "token-for-bob",
    "user_a_token_expires_at": null,
    "user_b_token_expires_at": null,
    "created_at": "2026-04-29T12:00:00Z"
  }
]
```

按创建时间倒序返回。

### 4. 获取当前用户和对方信息

`GET /auth/me`

请求头：

```http
Authorization: Bearer token-for-alice
```

成功响应：

```json
{
  "user": {
    "id": 1,
    "display_name": "Alice",
    "avatar": "🐶",
    "avatar_has_image": true,
    "avatar_updated_at": "2026-04-29T12:10:00Z",
    "created_at": "2026-04-29T12:00:00Z"
  },
  "counterpart": {
    "id": 2,
    "display_name": "Bob",
    "avatar": "🐱",
    "avatar_has_image": false,
    "avatar_updated_at": null,
    "created_at": "2026-04-29T12:00:00Z"
  },
  "pair_id": 1
}
```

### 5. 修改当前用户资料

`PATCH /auth/me`

请求头：

```http
Authorization: Bearer token-for-alice
```

请求体（所有字段都可选，不传即不修改）：

```json
{
  "display_name": "Alice 新",
  "avatar": "🦊"
}
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `display_name` | 否 | 新昵称，1 到 100 字符。 |
| `avatar` | 否 | 新头像（emoji 或短字符串），最长 64。 |

成功响应是更新后的用户对象，与 `GET /auth/me` 中 `user` 字段结构相同。当前用户可更新 `display_name`、`avatar` 和 `email`；`email` 空字符串会按 `null` 保存。

### 5.2 上传、清除和读取图片头像

图片头像和 emoji 头像并存：展示时优先显示上传图片；没有图片或图片读取失败时，回退 `avatar` emoji，再回退昵称首字。图片头像按私有媒体保存到 `MEDIA_ROOT`，数据库只保存相对 storage key 和元数据。

`POST /auth/me/avatar`

请求头：

```http
Authorization: Bearer token-for-alice
Content-Type: multipart/form-data
```

表单字段：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `file` | 是 | 支持 `image/jpeg`、`image/png`、`image/webp`、`image/gif`，大小受 `MAX_IMAGE_BYTES` 限制。 |

成功响应是更新后的 `UserOut`，其中 `avatar_has_image` 为 `true`，`avatar_updated_at` 为本次更新时间。非法类型返回 `415`，超限返回 `413`。

`DELETE /auth/me/avatar`

清除当前用户上传的图片头像，成功响应是更新后的 `UserOut`，其中 `avatar_has_image` 为 `false`，原有 `avatar` emoji 保留。

`GET /users/{user_id}/avatar`

请求头可使用当前用户 `Bearer` token 或管理员 `X-Admin-Key`。只有同一 pair 的双方和管理员可读取；未上传、已清除、文件缺失或无权限时返回 `404`。成功时返回头像 JPEG 文件，并带 `Cache-Control: private, max-age=604800`。

### 5.3 安全密码与密码会话

`POST /auth/login/password` 接收 `{ "login_name": "xiaohua", "password": "..." }`，成功后返回 `access_token`、`token_type: "bearer"` 和 90 天后的 `expires_at`。错误账号与错误密码统一返回“登录名或安全密码不正确”。同一登录名或同一 IP 在 15 分钟内失败达到 5 次后返回 `429`（带 `Retry-After`），冷却从 30 秒起按次数翻倍、最长 15 分钟；登录成功会清零该登录名和 IP 的失败计数。计数保存在后端进程内存中，重启后清空。

`GET /auth/me/security-password` 返回当前用户的规范化登录名、是否已配置及更新时间。`PUT /auth/me/security-password` 只需当前 Bearer 鉴权，接收登录名和新密码，设置或重置后撤销该用户全部旧 `password` 来源会话，并在响应中返回新会话和最新 `security` 状态；`entry` 来源入口 token 不受影响。

登录名会执行 NFKC、去除首尾空白和 casefold，允许 3–32 个 Unicode 字母/数字及 `._-`，并通过唯一索引避免大小写或全半角重复。密码允许 Unicode、空格和粘贴，长度为 15–128；凭据使用 Argon2id 单向哈希，接口与日志均不返回明文或哈希。

### 5.3.1 合上手账

`POST /auth/me/dissolve`

请求头：

```http
Authorization: Bearer <token>
Content-Type: application/json
```

请求体：

```json
{ "message": "谢谢你来过。" }
```

`message` 可选，最长 500 字，空白按未留言处理。成功返回 `204`，并在响应返回前写入合上时间。时间线、媒体和 pair 内容保留，不删除。之后该 pair 双方的 Bearer 鉴权和正确密码登录都返回 `410`：

```json
{
  "detail": {
    "code": "pair_dissolved",
    "message": "谢谢你来过。",
    "from_display_name": "Alice"
  }
}
```

未留言时 `message` 为默认句「我们已经把这本手账合上了。」。错误密码仍返回 `401`。管理端列出 pair 时带 `dissolved_at`。习惯提醒跳过已合上的 pair。

### 5.4 共享语录库

`GET /quotes`、`POST /quotes`、`DELETE /quotes/{quote_id}`

语录库按 pair 共享，双方都可以查看、添加和删除。首页 `/auth/anniversary` 在普通日会从当前 pair 的数据库语录和 `default_quotes` 全站共享兜底语录表合并后的随机池中取一句。应用启动和普通日读取时都会自动补齐默认语录。新增和删除接口都会在响应返回前提交数据库，前端保存后可以立即刷新读到最新内容。前端语录管理集中在 `/me`，Timeline 首页只展示当前纪念日话语和刷新入口。

新增请求体：

```json
{
  "text": "如果碰不到你的双唇，你的笑容就是我的吻痕"
}
```

成功响应：

```json
{
  "id": 1,
  "pair_id": 1,
  "author_id": 1,
  "text": "如果碰不到你的双唇，你的笑容就是我的吻痕",
  "created_at": "2026-04-29T12:00:00Z"
}
```

### 6. 创建事件

`POST /events`

请求体：

```json
{
  "title": "第一次旅行",
  "description": "周末去海边",
  "occurred_at": "2026-04-29T10:00:00Z",
  "visibility_mode": "mutual_submit"
}
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 事件标题，1 到 200 字符。 |
| `description` | 否 | 事件描述。 |
| `occurred_at` | 否 | 事件发生时间。 |
| `visibility_mode` | 否 | `public` 或 `mutual_submit`，默认 `public`。 |

成功响应会返回事件详情和当前可见内容。

### 7. 获取事件列表

`GET /events`

成功响应：

```json
[
  {
    "id": 1,
    "pair_id": 1,
    "creator_id": 1,
    "title": "第一次旅行",
    "description": "周末去海边",
    "occurred_at": "2026-04-29T10:00:00Z",
    "visibility_mode": "mutual_submit",
    "created_at": "2026-04-29T12:00:00Z",
    "submission_state": {
      "current_user_submitted": true,
      "counterpart_submitted": false,
      "unlocked": false
    }
  }
]
```

### 8. 获取事件详情

`GET /events/{event_id}`

成功响应包含：

- 事件基础信息。
- `submission_state`。
- 按可见规则过滤后的 `contents.comments` 和 `contents.images`。

### 9. 修改事件

`PATCH /events/{event_id}`

只有事件创建者可以修改。

请求体可传部分字段：

```json
{
  "title": "更新后的标题",
  "description": "更新后的描述",
  "visibility_mode": "public"
}
```

非创建者请求会返回 `403`。

### 10. 删除事件

`DELETE /events/{event_id}`

只有事件创建者可以删除。成功返回 `204`。

### 11. 提交评论

`POST /events/{event_id}/comments`

请求体：

```json
{
  "text": "我先写下我的感受"
}
```

成功响应：

```json
{
  "type": "comment",
  "id": 1,
  "event_id": 1,
  "author_id": 1,
  "text": "我先写下我的感受",
  "created_at": "2026-04-29T12:00:00Z"
}
```

### 12. 上传图片

`POST /events/{event_id}/images`

请求类型：`multipart/form-data`

字段：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `file` | 是 | 图片文件。 |
| `width` | 否 | 图片宽度，单位像素。 |
| `height` | 否 | 图片高度，单位像素。 |

支持的图片 MIME 类型：

- `image/jpeg`
- `image/png`
- `image/webp`
- `image/gif`

单张图片最大字节数由环境变量 `MAX_IMAGE_BYTES` 控制，默认 10MB。超出返回 `413`，不支持的 MIME 类型返回 `415`。上传成功后原图写入 `MEDIA_ROOT/images/originals/{pair_id}/{event_id}/...`，约 360px JPEG 缩略图写入 `MEDIA_ROOT/images/thumbs/{pair_id}/{event_id}/...`，数据库只保存相对 key、MIME、尺寸和大小等元数据。如果数据库提交失败，已写入的原图和缩略图会被清理。详情页优先加载缩略图，点开大图时再加载原图。

curl 示例：

```bash
curl -X POST "http://127.0.0.1:8000/events/1/images" \
  -H "Authorization: Bearer token-for-alice" \
  -F "file=@photo.jpg;type=image/jpeg" \
  -F "width=1024" \
  -F "height=768"
```

成功响应：

```json
{
  "type": "image",
  "id": 1,
  "event_id": 1,
  "author_id": 1,
  "mime_type": "image/jpeg",
  "size_bytes": 234567,
  "width": 1024,
  "height": 768,
  "created_at": "2026-04-29T12:00:00Z"
}
```

### 13. 获取事件内容

`GET /events/{event_id}/contents`

成功响应：

```json
{
  "submission_state": {
    "current_user_submitted": true,
    "counterpart_submitted": true,
    "unlocked": true
  },
  "comments": [
    {
      "type": "comment",
      "id": 1,
      "event_id": 1,
      "author_id": 1,
      "text": "我先写下我的感受",
      "created_at": "2026-04-29T12:00:00Z"
    }
  ],
  "images": [
    {
      "type": "image",
      "id": 1,
      "event_id": 1,
      "author_id": 1,
      "mime_type": "image/jpeg",
      "size_bytes": 234567,
      "width": 1024,
      "height": 768,
      "created_at": "2026-04-29T12:00:00Z"
    }
  ]
}
```

按 `mutual_submit` 规则未解锁时，两个数组只包含当前用户自己提交的内容。

### 14. 下载图片文件

`GET /images/{image_id}/file`

返回原始图片文件流。接口优先读取 `images.storage_key` 指向的本地媒体文件；旧记录没有 key 时回退读取 `images.data`。如果当前用户无权访问该图片，或 `mutual_submit` 事件还未解锁，会返回 `403`；图片不存在返回 `404`。响应会带 `Cache-Control: private` 缓存头。

### 15. 下载图片缩略图

`GET /images/{image_id}/thumb`

返回 JPEG 缩略图。接口优先读取 `images.thumb_storage_key` 指向的本地媒体文件；旧记录没有 key 时回退读取 `images.thumb_data`；如果旧图片还没有缩略图，首次请求会从 `images.data` 懒生成，写入 `MEDIA_ROOT` 并保存 `thumb_storage_key`，不再写回数据库 BLOB。落盘失败时只返回本次生成的缩略图，不持久化。响应会带 `Cache-Control: private` 缓存头。

## 历史图片与旧回执

已有数据库如果仍包含 `images.data` / `images.thumb_data`，接口会回退读取这些 BLOB；新图片只写 `MEDIA_ROOT` 和 storage key。旧 `love_receipts` 会在应用启动时幂等转换为旧式 `gift_received` 收礼事件。迁移服务器时需要同时备份数据库和 `love_book_media` volume。

## 已停用语音数据

语音上传、下载和网页播放能力已经移除。已有部署中的 `voices` 表、BLOB 和 `MEDIA_ROOT/voices` 文件不会在启动或部署时自动删除，只作为不可达备份保留；新安装环境不再创建 `voices` 表。删除一个旧事件时，后端只清理该事件对应的旧 `voices` 行以兼容外键约束，不清理其他历史语音或媒体文件。

## 手账导出

`GET /journal?scope=all|range|meeting&start=YYYY-MM-DD&end=YYYY-MM-DD&meeting_id=N`

只读接口，`Bearer` 鉴权，只返回当前 pair 的内容；未鉴权 401，pair 已合上 410。`scope` 默认 `all`；`range` 必须带 `start` 和 `end`（按事件北京时间日期筛选）；`meeting` 必须带 `meeting_id`，不属于当前 pair 的见面返回 404。参数缺失或开始晚于结束返回 422；范围内超过 2000 条事件返回 422「范围太大，请缩小日期范围」。

响应 `JournalOut`：

- `scope`、`title`（全部为「我们的手账」，恰好是一整个自然月的范围为 `YYYY年M月`，其他日期范围为 `YYYY.MM.DD - YYYY.MM.DD`，见面为见面标题）、`start`、`end`、`generated_at`。
- `pair`：`users` 两人（当前用户在前，含 `id`、`display_name`、`avatar`、`avatar_has_image`、`avatar_updated_at`）、`together_since`、`together_days`。
- `meetings[]`：范围内的见面 `{id, title, started_on, ended_on}`。
- `months[]`：按北京时间分月 `{month: "YYYY-MM", label: "YYYY年M月", entries[]}`，条目按发生时间升序。
- `stats`：`entry_count`、`image_count`、`gift_count`、`meeting_count`。

`JournalEntry` 为 `{id, kind, title, description, occurred_at, creator_id, meeting_session_id, meeting_title, locked, images[{id, width, height}], comments[{id, author_id, content, created_at}], gift}`。`gift` 非礼物为 `null`，礼物为 `{state, sender_id, receiver_id, wrap_style, teaser, opened_at, feelings, rating, feedback}`。图片只返回 ID，像素仍通过 `/images/{id}/thumb|file` 读取。

为避免导出提前泄露内容，对双方（包括送礼人）一律遮罩：未解锁的 `mutual_submit` 事件 `locked=true`、标题为「还没解锁的小事」；未拆礼物标题为「一份还没拆的礼物」。两者都不返回描述、图片和评论，未拆礼物也不返回感受、评分和反馈。

## 典型流程

### 公开事件

1. 管理员调用 `POST /admin/pairs` 创建 Alice 和 Bob，拿到两个 token。
2. Alice 调用 `POST /events` 创建事件，`visibility_mode` 使用 `public`。
3. Alice 提交评论或图片。
4. Bob 调用 `GET /events/{event_id}/contents`，立即能看到 Alice 的内容。

### 互锁事件

1. Alice 创建事件，`visibility_mode` 使用 `mutual_submit`。
2. Alice 提交评论。
3. Bob 此时查看内容，只能看到状态：`counterpart_submitted=true`，但看不到 Alice 的评论文本。
4. Bob 提交评论或图片中任意一种内容。
5. 双方都已提交评论或图片，事件解锁。
6. Alice 和 Bob 都能看到全部评论和图片，并能下载对应的图片文件。

## 测试

测试覆盖：

- 管理密钥校验。
- token 鉴权。
- token 过期时间创建、过期拒绝和旧 token 永久有效兼容。
- 当前用户和 counterpart 查询。
- pair 隔离权限。
- 公开事件立即可见。
- 互锁事件任意内容提交后解锁。
- 语音路由已移除，旧语音不参与互锁提交状态。
- 删除含旧语音行的事件时兼容遗留 `voices` 表外键，并保留其他历史语音数据。
- 图片上传后原图和缩略图落盘到 `MEDIA_ROOT`，数据库不再写新图片 BLOB，详情页缩略图接口不拉取原图。
- 旧 `images.data` / `images.thumb_data` 图片仍可读取，避免升级后历史图片失效。
- 只有事件创建者可以修改和删除事件。
- 情侣共享语录库的添加、列表、删除和 pair 隔离权限。
- 包礼物、拆开时间门槛、收礼人遮罩、拆开后回应和送礼人重新包装（`tests/test_gift_wrap.py`）。
- 手账导出的范围选择、按月分组、锁定与未拆礼物遮罩和错误码（`tests/test_journal.py`）。

## 像素跑酷排行榜

`GET /game/leaderboard` 和 `POST /game/leaderboard` 均为匿名接口。读取接口返回全站前 3 名 `items` 与当前 `threshold`；不足 3 人时门槛为 0。提交体为 `{ "player_name": "小花", "score": 128 }`，名字去除首尾空白后须为 1–12 个 Unicode 字符，分数须为非负 32 位整数。

榜单按分数降序、创建时间升序、ID 升序排列，同分时较早纪录优先。提交接口返回 `entered`、可空的 `rank`、最新 `items` 和 `threshold`；未入榜的成绩不会保留，成功写入后会在返回前提交并清理第 11 名以后记录。

运行测试：

```powershell
python -m pytest tests -q
```

## 注意事项

- 入口 token 默认永久有效，也可以在创建 pair 时指定过期时间；密码会话固定 90 天有效，重置凭据时只撤销旧密码会话。
- v1 自动建表，并带少量轻量级补列和索引逻辑（包括用户安全凭据字段、`device_tokens.source` 与唯一登录名索引）。已有生产 token 会迁移为 `entry` 来源，`expires_at` 为 `NULL` 时继续永久有效。
- SQLite 适合本地开发；正式部署建议改成 PostgreSQL，并增加迁移、备份和文件存储策略。
- 图片文件默认保存到 `MEDIA_ROOT` 本地目录；Docker 生产部署已用 `love_book_media` named volume 持久化，服务器迁移时要和数据库一起备份。旧语音文件仍可能存在于该 volume 中，除非运维在备份后手动清理。
- `.env` 不应提交到版本库；项目已在 `.gitignore` 中排除 `.env`。
- `ADMIN_KEY` 默认值是 `change-me`，正式环境必须改掉。
- 前端代码在 `web/`，不参与后端 Python 测试。`web/node_modules/`、`web/.next/`、`web/.env.local` 已在 `.gitignore` 中排除。

## 首页纪念日与节日提醒

- 创建 pair 时可设置 `love_started_on` 情侣日期；旧数据未设置时回退到 pair 创建日期。
- 登录后的 `/timeline` 会调用 `GET /auth/anniversary`，展示“双方昵称在一起第 N 天”、520/1314/整月纪念、固定恋爱节日、中国大陆节假日/调休信息和普通日本地语录。
- `/timeline` 把事件按发生时间 `occurred_at` 所在月份（北京时间）排成一本手账，没有发生时间时回退创建时间 `created_at`；默认翻开当前月份；书页高度固定贴合屏幕，一个月记录多时分成多页往后翻，左右划、前后按钮或月份选择器切换。前端一次性读取 `GET /events`，不按月分页请求。
- 登录后的用户页面显示固定底边栏：首页 `/timeline`、周期 `/cycle`、中间加号“记一笔”、约会 `/todo`、习惯 `/habits`；详情页归属 Timeline，`/me` 通过顶部头像进入。
- 首页标题区不放 `/cycle`、`/todo` 快捷图标，入口统一走底边栏。
- 首页不再常驻展示周期入口；仅在预计月经开始前本机配置的 N 天到预计当天、且今日尚未记录时弹出周期记录提醒，可进入 `/cycle?quickLog=today` 填写或选择当天暂时不写。
- 一言模块已弃用；非特殊日后端从当前 pair 的 `quotes` 数据库语录库和 `default_quotes` 全站共享兜底语录表合并后的随机池中取一句。
- Timeline 首页进入时预读 5 句语录，点击语录文案立即换句，剩余 2 句时后台补充；页面不展示刷新图标或动态小狗，语录管理继续集中在 `/me`。
- 节假日信息使用 `https://timor.tech/api/holiday/info/{YYYY-MM-DD}`；接口失败时静默跳过节假日标签，不影响首页加载。
## 周期日历 Dashboard

- 前端新增 `/cycle` 页面，登录后可通过首页周期提醒进入，或直接访问该路由。
- 后端新增 `/cycles` API，所有接口复用现有 Bearer token 鉴权，并按当前 pair 共享周期记录。
- 新增 `cycle_daily_logs` 表，使用 `pair_id + date` 唯一约束保存单日记录；用户事实记录以是否经期、流量、症状、心情、BBT、宫颈黏液、备注、创建/更新用户与时间为准，非经期阶段由系统按已有周期数据推算。
- `GET /cycles/dashboard?start=YYYY-MM-DD&end=YYYY-MM-DD` 返回区间内已记录日期、今天及之后的预测日期、已有经期锚点时今天之前未记录日期的非经期阶段展示、统计信息和空状态。
- `stats.has_prediction` 表示是否存在有效经期锚点。没有锚点时为 `false`，`current_cycle_day`、`last_period_start`、`next_period_start`、`next_period_end`、`ovulation_date`、`fertile_start`、`fertile_end`、`prediction_start`、`prediction_end` 均为 `null`，未记录日期保持空白，不编造预测；前端此时展示首次记录邀请。
- `PUT /cycles/logs/{date}`、`PUT /cycles/logs/{date}/dashboard?start=YYYY-MM-DD&end=YYYY-MM-DD`、`DELETE /cycles/logs/{date}` 用于保存、保存并返回重算 dashboard 和删除单日记录；写接口在返回前完成提交。演示数据和清空全部记录的接口已移除。
- 预测逻辑只基于当前已保存记录做参考展示：经期开始日由连续经期日分段识别，只有 2-10 天的经期段才作为周期开始锚点（仍延续到昨天的进行中经期段只受 10 天上限约束），周期长度过滤 21-45 天异常间隔，最近 6 个有效周期参与计算且最近 3 个权重更高；有锚点但有效周期不足时使用 28 天周期、5 天经期默认值。今天及之后的未记录日期会生成完整预测；今天之前的未记录日期在已有经期锚点时只展示非经期阶段，不回填经期。已记录非经期日的阶段同样由系统推算，但 `is_period=false` 的事实优先，不会被阶段推算改成经期。前端保存周期记录后会使用重算后的 dashboard 实时刷新下个周期预测和日历填充。
- 周期页面“下次经期”展示必须使用 `next_period_start` 到 `next_period_end`，并与日历预测经期色块保持一致；`prediction_start` 到 `prediction_end` 只表示开始日可能浮动范围，不能当作整段经期展示。
- 周期术语不再使用独立知识卡；基础体温 BBT、宫颈黏液、易孕期、排卵日、卵泡期、黄体期等关键词在不干扰按钮和日期格点击的位置提供百科外链，默认使用大陆网络更稳定的百度百科搜索；可信度属于系统算法说明，只在页面内用短文案解释。
- 周期提醒提前天数保存在当前浏览器 localStorage：`love-book:cycle-reminder-days:{pairId}`，默认 3 天、页面限制 1-7 天；当天“暂时不写”状态保存为 `love-book:cycle-reminder-dismissed:{pairId}:{yyyy-MM-dd}`。
- 页面文案保持“记录和预测仅供参考”，不提供医疗诊断或避孕建议。
- 周期邮件提醒保存在 `cycle_reminder_settings`（每个 pair 一行）：`enabled`、`days_before`（默认 3，1-7）、`recipient_user_id`（默认对方，必须是 pair 双方之一，否则 422）。`GET /cycles/reminder` 额外返回 `recipient_has_email`、`next_period_start` 和 `next_send_on`。后端 lifespan 里的后台任务每天服务器本地时间 9:00 扫描：预测下次经期开始日减去提前天数 ≤ 今天 < 开始日时，给收件人发一封带入口 token 的 `/cycle` 邮件；已合上的 pair、收件人没有邮箱、没有预测时跳过。`cycle_reminder_runs` 按 `pair_id + period_start` 去重，同一个预测周期只发一次，每发成功一封立即提交。

## 约会计划（/todo）

- `/todo` 页面标题为“约会计划”：登录后从底边栏“约会”进入，复用 Bearer token 鉴权，数据按 pair 双方共享。礼物已由“包礼物 + 拆礼物”承担，不在这里重复。
- 页面顶部是“下一次见面”：标题（点击打开共享见面编辑窗口）、日期范围、倒计时（N 天后 / 明天 / 今天正在见面第几天）和准备进度条；有多次未来见面时可切换，也可“再定一次”。还没有未来见面时显示“定下一次见面”，默认填下一个周六到周日，重叠时提示会合并进较早的见面。`/todo?meeting=ID` 直接打开那次见面。
- 新建一次见面（`POST /meeting-sessions`）且结束日不早于北京时间今天、没有被合并进已有见面时，后端给对方发一封“{名字} 定好了下次见面”的邮件，按钮“一起排计划”带对方的入口 token 指向 `/todo?meeting=ID`；合并、修改、取消和过去的见面都不发。
- 事项分类只有 `food` 吃、`play` 玩、`stay` 住、`prep` 准备。主体参考 Notion 日历：见面的每一天是一列（手机一列加日期切换，平板两列，桌面最多四列），上方“全天”行放排了日子但没定时间的事，下方是 15 分钟吸附的时间网格；点空白处就地加一件事（选分类、微调时间），拖动卡片换日子和时间，拖底边改结束时间，重叠的事并排显示，今天显示当前时间线。右侧“还没排时间”放挂在这次见面但没排日子的吃 / 玩 / 住，“出发前要准备”是准备清单，“上次没赶上的”是没挂见面或所属见面已过去还没做的事（可一键“放进这次”），“一起做过的”折叠已完成历史。
- 事项排期字段：`scheduled_on`（见面里的某一天）、`start_minute`（0-1439）、`end_minute`（1-1440）。排期必须先挂到见面且日期在见面范围内，否则 422；只给开始时间时默认 1 小时（不超过当天结束）；结束不晚于开始返回 422；`scheduled_on=null` 同时清空时间；换到别的见面且没给新排期时清空排期。
- 任意一方点一下圆圈即完成，再点取消；留言和照片都是可选记录，不参与完成判定。完成后行内出现“写进手账”：`POST /todos/items/{id}/journal` 用事项标题、描述和留言（`作者：内容`）生成一条公开时间线事件，复制本地可读的照片，时间取排好的时段（不晚于完成时间时），否则取完成时间（所属见面已结束时取见面最后一天 20:00，北京时间），并按日期自动归入见面；接口幂等，已写过时返回原事件，前端随即跳到 `/timeline/{id}`，之后显示“去手账看看”。手账事件被删除后可重新写入。
- 详情面板（手机为覆盖底边栏的底部弹窗，`lg` 以上为右侧抽屉）可改标题、分类、所属见面（含“先不放进见面”）、哪一天和几点（或全天）、描述，写留言、传照片、删除事项；页面每 8 秒后台刷新，页面隐藏时暂停，失败保留上次数据只提示一次。
- 取消见面时其事项解除所属见面并清空排期；见面合并时事项跟随保留下来的见面。事项操作本身不发邮件。
- Todo 图片写入 `MEDIA_ROOT/todo/images/...`，数据库只保存 `todo_images.storage_key` / `todo_images.thumb_storage_key`，下载接口为 `/todo-images/{image_id}/file` 和 `/todo-images/{image_id}/thumb`；同 pair 双方可通过 `DELETE /todo-images/{image_id}` 删除图片，后端删除记录并尽力清理文件。
- 升级时 `init_db()` 为 `todo_items` 补 `meeting_session_id`、`completed_at`、`completed_by_id`、`journal_event_id`、`scheduled_on`、`start_minute`、`end_minute` 列，并一次性回填：旧数据里双方都评论过的事项记为已完成，旧安排日期落在某次见面内的事项挂到该见面。旧的 `wish` 心愿事项连同它们的照片（记录和文件）、留言和旧表行在每次启动时删除，然后 MySQL / MariaDB 把 `todo_items.category` 修复为 `food/play/stay/prep`。旧的 `todo_candidates`、`todo_schedules`、`todo_restaurants`、`ai_settings` 表和 `users.location_*` 列只作为不可达备份保留，不再读写，也不会自动删除；删除事项时会顺带删掉它在旧表里的行。
- 高德 MCP、LLM 分类、管理端 AI 配置、常用位置、天气和抽奖已全部移除，后端镜像不再安装 Node.js；`AMAP_MAPS_API_KEY`、`LLM_*` 环境变量不再读取，可以从服务器 `.env` 删掉。

## 习惯页与每日提醒

- 登录后新增 `/habits` 页面，底边栏最后一项进入习惯页；原 `/me` 设置页继续存在，通过顶部用户头像进入。
- 习惯按用户各自管理，双方互相可见：当前用户可新增、编辑颜色/标题、停用自己的习惯，对方习惯只读展示。
- `/habits` 顶部日期看板采用更高层次的液态玻璃日历容器，支持周视图和月视图，默认周视图并从周一开始；每个格子双方各占一半，每半边按该用户启用习惯数量等分，完成项填充对应颜色；双方当天全部完成时显示低调融合完成态和低干扰庆祝动画。
- 下方清单是上下排列的全宽液态玻璃折叠板块，桌面和移动端都不做左右两栏；默认展开自己、折叠对方；点击自己的习惯会对当前选中日期完成/取消，支持点击昨天或更早日期补记。新增习惯输入框左侧只有一个颜色按钮，直接新增使用默认玫瑰色，点开后展示调色板、明亮预设色和自定义颜色；习惯颜色只在新增或编辑时选择一次，不在每条任务行重复铺开；完成后的任务行整体切换为鼠尾草绿色并播放完成反馈动画。
- 后端新增 `/habits/dashboard?start=YYYY-MM-DD&end=YYYY-MM-DD`、`POST /habits/tasks`、`PATCH /habits/tasks/{id}`、`DELETE /habits/tasks/{id}`、`POST /habits/tasks/{id}/toggle`，全部复用 Bearer token 并按当前 pair 隔离。
- 数据表包括 `habit_tasks`、`habit_checkins` 和 `habit_reminder_runs`；写接口返回前完成数据库提交。
- FastAPI lifespan 内置轻量习惯提醒任务，每天服务器本地时间 00:01 检查昨天。用户昨天有启用习惯且未全部完成时发送邮件；全部完成、无邮箱、无启用习惯或习惯已停用时不发送。提醒邮件链接到 `/habits?date=YYYY-MM-DD`，可携带 token 免登录补记；扫描在工作线程中执行，不阻塞事件循环；每封邮件实际投递成功后立即提交该用户的 `habit_reminder_runs` 去重记录，临时投递失败不会被误记为已发送，单个用户失败会记录日志并跳过，不会中断扫描，也不会让已发送用户在重试时收到重复邮件。

## 包礼物、拆礼物与旧收礼事件

- 礼物事件类型为 `gift`：由送礼人创建，收礼人固定是 pair 中的另一方，可见方式固定为 `public`。旧单方记录的 `gift_received` 事件继续展示（视为已拆开，创建者仍可按原方式 PATCH），但不再有新建入口；`POST /events/gifts` 已移除（返回 405），`POST /events` 传 `event_kind=gift` 返回 422。
- `POST /events/gifts/wrap`（multipart）包一份礼物，返回 201 `EventDetail`：
  - `title` 礼物名称，必填，1–200 字；`message` 藏在里面的话，最多 2000 字，保存为 `description`；`teaser` 拆开前可见的小提示，最多 120 字。
  - `wrap_style` 包装纸：`rose`（默认）/ `peach` / `sage` / `cream` / `starry`；`open_at` 可选的最早拆开时间（ISO 8601）；`occurred_at` 可选；`files` 0–6 张照片。
  - 事件及全部照片在同一事务中提交；失败时回滚并清理已写文件。礼物日期落在见面范围内时保持 `gift`，同时写入 `meeting_session_id`。
  - 给收礼人发一封「你收到一份礼物」邮件，只说明谁送了礼物并附链接，不含名称、正文、小提示或照片。
- `POST /events/{event_id}/gift/open` 收礼人拆开礼物，返回 200 `EventDetail`。非礼物或不在当前 pair 返回 404，非收礼人返回 403，未到 `open_at` 返回 409「还没到拆开的时间」；已拆开时直接返回当前详情（幂等）。首次拆开会给送礼人发「TA 拆开了你的礼物」邮件，同样不含内容。
- `PUT /events/{event_id}/gift/response`（JSON）收礼人写回应：`feelings` 最多 3 个且不重复，`rating` 1–5 或 `null`，`feedback` 最多 2000 字。返回 200 `EventDetail`；非收礼人 403，非礼物 404，未拆开 409，校验失败 422。`feelings` 取值为 `happy / surprised / touched / reassured / cherished / hug / disappointed / wronged / pressured / not_my_style / upset / complicated`。
- `PATCH /events/{event_id}` 对 `gift`：送礼人在拆开前可改 `title`、`description`（也接受 `message`）、`gift_teaser`、`gift_wrap_style`、`gift_open_at`；拆开后再改这些字段返回 409，收礼人修改返回 403，`gift_rating` / `gift_feelings` 只能走回应接口（422）。`event_kind=offline_meeting` 只把礼物归入见面并保持 `gift` 类型；为未拆礼物新建的单日见面标题为「一份礼物」，避免从见面标题看到礼物名称。改成其它类型返回 422；非礼物事件设置包装字段也返回 422。
- `EventSummary` / `EventDetail` 新增 `gift_state`（`wrapped` / `opened`，非礼物为 `null`）、`gift_receiver_id`、`gift_wrap_style`、`gift_teaser`、`gift_open_at`、`gift_opened_at`、`gift_feedback`、`gift_responded_at`、`gift_masked`、`gift_can_open`。旧 `gift_received` 的 `gift_state` 为 `opened`，`gift_feedback` 缺失时回退 `description`。
- 礼物未拆开时，收礼人看到的是遮罩视图：`gift_masked=true`，`title` 为空字符串，`description` 为 `null`，没有图片和评论；`/images/{id}/thumb` 与 `/images/{id}/file` 返回 403，评论和上传图片返回 409。送礼人看到完整内容。收礼人收到的评论邮件在礼物拆开前同样不带正文。
- 启动时 `events` 自动补可空列 `gift_receiver_id`、`gift_wrap_style`、`gift_teaser`、`gift_open_at`、`gift_opened_at`、`gift_feedback`、`gift_responded_at`；MySQL / MariaDB 会把 `events.event_kind` ENUM 修复为包含 `gift`。
- 启动迁移会把所有旧 `love_receipts` 幂等转换为 `gift_received` 收礼事件并复制媒体；旧心情迁入 `gift_feelings`，旧图片 ID 使用确定性目标路径和唯一映射避免重复。旧 `GET /love-receipts` 与详情仅供历史跳转；旧创建、状态推进和提交回执接口不论参数如何都固定返回 `410 Gone`，不写库也不发邮件。
- `/timeline`、`/cycle`、`/todo`、`/habits` 顶部 `AppHeader` 右侧提供退出按钮，点击后需二次确认；`/me` 设置页同样保留退出。管理端继续保留独立的管理员退出操作。
