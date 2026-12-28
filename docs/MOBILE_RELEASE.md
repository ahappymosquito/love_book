# Love Book 自用主屏应用

当前交付为在线 PWA，复用 Web 服务，无需开发者账号、应用商店或独立安装包。手机安装步骤见[前端说明](../web/README.md)。安装前确认使用自己的设备和固定的 HTTPS 来源，主域与 www 的本机存储彼此独立。

## 登录与权限

- 启动地址和应用标识均为 `/`。不会将密码或入口口令写进图标、安装清单、更新请求或 Service Worker 缓存。沿用原有本机 Bearer 会话，安全密码登录仍为 90 天，入口口令按服务端有效期执行。首次从主屏打开时，特别是 iPhone，不能假定浏览器的 localStorage 会迁移。使用安全密码或粘贴本人入口口令登录一次即可。
- 校验新口令成功才写入本机。启动时核验最多等待 15 秒，网络失败保留凭据，联网重试。回前台复核有效性，401 或已合上手账才清除对应登录。同一存储空间的其他窗口收到退出或换号事件会返回首页。禁用存储时仅在内存中登录，禁用自动重载。
- 点击上传才打开系统选图器。手账、礼物和约会可多选，头像单选。网页只能访问用户选中的文件，无法自行请求完整照片库权限。不使用位置、摄像头或麦克风。Nginx 权限策略见[部署说明](DEPLOYMENT.md)。

## 系统消息提醒

推送默认开启。已获系统授权的设备登录时会自动订阅，回到前台时复核。首次使用请在手账首页点「开启提醒」，再在系统弹窗中允许。点「不用了」或在设置关闭后，本机按账号记住选择，重新登录也不会自动打开。仍可从头像 → 本机消息提醒 → 开启消息提醒恢复。iPhone 请使用 iOS 16.4 或更新版本，从主屏图标打开。可点「发送测试提醒」检查当前设备，推送服务接收不代表系统一定展示。被拒绝后需去系统设置重新允许。浏览器兼容性、推送服务网络连通性、专注及省电模式都会影响送达。

新小事、时间线留言、包好或拆开礼物和新见面邀请触发通知，不推送正文、照片、入口口令或周期数据。未开启或发送失败时邮件机制仍独立运行。关闭提醒只对本机生效。退出时尝试取消订阅，发送前检查会话和手账状态。

服务器使用真实 HTTPS 的 `APP_WEB_URL` 作为 VAPID 联系地址，需能访问对应浏览器的推送服务。持久卷内 `MEDIA_ROOT/.push/vapid.pem` 只供后端签名，须与媒体一起安全备份，不能对外提供。只有生产环境实际投递，测试使用模拟网络。

## 手账翻页验收

用 11 月和 12 月各有多条记录的手账验收，其中一天包含上午和晚上的记录。向左滑依次看到较晚的记录，11 月末页接 12 月首页。向右滑按原路返回，预览与松手后的日期一致。用底部按钮复查同一顺序，下一页从当前页下方露出，上一页沿左侧装订边落回。

从非末页点入详情，分别用浏览器后退和顶栏返回，确认记录与对开页不变。手机向左拖动并停住时，当前页左边固定，纸边弯曲并露出下层纸页。分别从上角和下角拖动相同距离，确认靠近手指的一侧先卷起，纸背、高光和投影跟随触点移动。向右拖动时上一页从书脊落回。短拖松手或系统取消手势时回到原页，翻到边界仍有轻微阻力。首页手账视图抑制纵向回弹，见面列表和弹窗仍可纵向滚动。开启系统减弱动效后，翻页只淡入淡出。

前端生产构建在 127.0.0.1:3314 运行时，执行 `python web/tests/journal_layout.py` 做无界面模拟验收。测试使用虚拟数据，覆盖 407×885、430×932 两种 DPR 3 触屏视口以及平板和桌面。

## 更新与离线

- 每次生产构建生成独立构建标识，前端和 `/pwa-build` 使用同一个值。应用发行版本仍读取 `VERSION`。多实例部署要共用同一个构建，避免不同构建交替响应。部署时保证旧静态资源在过渡期仍可访问。
- 主屏应用启动、联网、切回前台和前台每 30 分钟检查一次。检测到新构建时仅在已持久登录、首页空闲至少 30 秒、无表单、无弹窗且未打开创建窗口时自动重载，5 分钟内不重复。其他页面等下次安全检查或重新打开。设置页提供「检查更新」，有新版时可确认后手动重载。页面重载前请保存草稿、等待上传或导出结束。
- 仅生产安全上下文注册 `/sw.js`。导航走网络，Worker 不使用 Cache Storage，不拦截 API、管理页、图片请求或写操作。注册成功后离线打开显示独立重试页，恢复网络后重载。不能离线浏览或新增记录，也不后台补发请求。开发模式不注册 Worker，避免影响热更新。
- 图标源稿为 `web/public/book.svg`。常规图标输出 192 和 512 像素，Apple 触屏图标 180 像素。Android 可裁切图标用 432 像素源稿四周各加 40 像素同色背景，输出 512 像素。

## 历史评估

以下为早期备选路线，未纳入当前自用范围。

评估日期为 2026-12-17。以下是决策建议，仓库当前提供 Next.js 网页和 FastAPI 服务，尚未交付移动安装包。费用按官方美元标价列出，实际以注册地区为准。

### 怎么选

两人自用先做可添加到主屏幕的 Web 应用（PWA）。先用在线模式验证相册选择、导出和登录，再决定是否值得维护两套签名和商店版本。需要系统分享接收、应用锁或独立安装包时，先试 Android 限量分发。需要面向公众分发时再启动双端审核。

| 路线 | 直接费用 | 安装和更新 | 主要限制 |
| --- | --- | --- | --- |
| [PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) | 无商店账号费，沿用现有域名、HTTPS 和服务器 | iPhone 从 Safari 分享菜单添加至主屏幕，Android 用兼容浏览器安装。部署后重新打开或刷新获取新页面 | 浏览器差异、登录态可能独立，首版需联网 |
| [Android 限量分发](https://developer.android.com/developer-verification/guides/limited-distribution) | 该计划免费，最多 20 台明确授权的设备 | 使用签名 APK，用户确认安装新版，保管签名密钥 | 按地区和设备核实开发者验证、安装来源和厂商限制，不能承诺静默更新 |
| [Google Play](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en) | 25 美元一次 | AAB 提交审核，商店分阶段更新 | 2023-11-13 后注册的个人账号，至少 12 名测试者连续参加封闭测试 14 天，之后才能[申请生产权限](https://support.google.com/googleplay/android-developer/answer/14151465) |
| 国内 Android 商店 | 按小米、华为等目标渠道分别核对主体、材料和费用 | 各渠道单独提审、灰度、更新 | 首先确认个人开发者能否发布该类应用，再决定渠道，不能套用 Google Play 报价 |
| [iOS App Store](https://developer.apple.com/cn/programs/) | 99 美元每会员年，另计 Mac 或 macOS 构建资源及真机 | 用 [Xcode](https://developer.apple.com/support/xcode/) 构建签名并提交，商店更新 | [TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/) 每个构建最多测试 90 天，长期自用需持续发新版本 |

按一人熟悉本项目、已有服务可用粗估，在线 PWA 首版约 2–4 人日，Android 原生容器首版另需 5–10 人日，iOS 在复用移动前端后另需 5–10 人日。估算含基础适配和真机回归，不含离线写入、推送、合规整改、设备采购、备案、审核排队和返工。双商店首年账号费合计 124 美元，之后 Apple 会员每年 99 美元。服务器、媒体存储、备份、带宽和邮件费用仍需单独核算。

### 备选方案的实施和更新

1. Web 入口先补 manifest、192/512 像素图标、Apple 触屏图标和独立窗口模式，启动地址固定为 `/`。安装地址不能含入口凭据。保留密码登录，验证主屏与浏览器间登录状态不互通时的体验。首版不离线缓存私密 API、原图、手账和周期记录。新版就绪时等待草稿保存、上传和导出完成再邀请刷新。
2. 安装包可先验证 Capacitor。当前 `web/src/app/timeline/[id]/page.tsx` 在运行时解析事件 ID，无法在构建时枚举私人记录。按 [Next.js 静态导出限制](https://nextjs.org/docs/app/guides/static-exports) 为移动端提供固定详情入口和运行时参数，复用 React 组件与鉴权 API，并适配安全存储、深链、分享和返回键。按 [Capacitor 配置](https://capacitorjs.com/docs/config) 内置前端资源，避免依赖开发用远程 URL。纯网页包装存在 [App Store 4.2](https://developer.apple.com/cn/app-store/review/guidelines/) 审核风险。
3. 后端先发向后兼容的 API，保留上个客户端版本可用。沿用 `VERSION` 作为展示版本，独立递增 Android versionCode 和 iOS 构建号。按 [Android 更新要求](https://developer.android.com/google/play/app-updates) 固定应用 ID 和签名体系，私钥离线备份。原生逻辑、包内页面和权限变更发新版，服务端内容和兼容接口按后端流程发布。故障时回滚兼容服务、暂停分发并提交更高构建号的修正版。
4. 验收覆盖 iPhone 15 Pro Max 和小米 17 Pro 横竖屏、弱网、拒绝权限、切后台、跨版本升级、退出后换账号、邮件深链、未拆礼物和互相提交遮罩、相册多选及大文件导出。商店审核使用独立虚拟情侣数据。

### 备选方案的权限与数据

| 场景 | 首版处理 | 拒绝或不可用时 |
| --- | --- | --- |
| 上传图片、头像 | 使用 [Android 系统选择器](https://developer.android.com/privacy-and-security/minimize-permission-requests) 和 [iOS PhotosUI](https://developer.apple.com/documentation/photosui)，仅访问用户选中的文件 | 可取消并保留文字。不索取完整相册、文件管理或相机权限 |
| 导出 | 系统分享或文件选择器，由用户选择保存位置 | 可直接下载或重试，不申请全盘存储 |
| 提醒 | 首版复用邮件。推送只在用户主动开启时申请，[Android 13+ 通知授权](https://developer.android.com/develop/ui/views/notifications/notification-permission) 和 [iOS 16.4+ 主屏 Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) 分别验证 | 应用内提醒或邮件，锁屏默认只显示通用文案，国内 Android 真机另测推送可达性 |
| 周期 | 手工记录，不接入 HealthKit 或 Health Connect。单独说明谁可以查看、修改及接收邮件，提供撤回共享和删除路径 | 关闭后仍可用其他手账功能 |
| 其他 | 无定位、通讯录、麦克风、短信、后台常驻或读取设备标识的需求 | 无需授权 |

### 公开发行前的检查

- 在境内提供 APP 互联网信息服务时，按[工信部备案通知](https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2023/art_920db564162e4312916a01bed6540ad8.html)核对 APP 备案，已有网站备案号不能直接视为已办妥。按 [Apple 中国大陆信息要求](https://developer.apple.com/cn/help/app-store-connect/reference/app-information/app-and-compliance-information)核对主体和编号。登录页跑酷带公开榜单，提交前确认游戏分类、所需材料及昵称举报处置方案。可将首版移动客户端限定为私密手账，保留现有网页玩法。
- 周期数据按敏感个人信息处理。公开运营前对照[个人信息保护法第 28–30、55 条](https://www.miit.gov.cn/jgsj/zfs/fl/art/2022/art_515a4b20c12f430eab54bb4f56d89f56.html)评估必要性、单独同意、影响评估、保存期限和撤回流程。Google Play 的[健康应用声明](https://support.google.com/googleplay/android-developer/answer/14738291)覆盖经期追踪，即使不请求系统健康权限也要按真实功能填写。
- 现有「合上手账」保留数据。需另行明确双方共享记录、照片、备份的删除和保留规则。准备隐私政策、数据披露及删除申请流程，若支持应用内创建账号，按 [Apple](https://developer.apple.com/cn/help/app-review/guideline-reference/5-1-1-account-deletion) 和 [Google Play](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en) 规则提供入口，Google Play 还需外部网页入口。
