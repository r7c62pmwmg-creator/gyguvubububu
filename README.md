# 抖音全屏工作台（PWA）0.3.0

## 项目内容
- 独立 PWA 外壳，可通过 iPhone Safari「添加到主屏幕」安装。
- 概览、设置、诊断、日志四个视图。
- 设置与日志保存在当前设备的 `localStorage`。
- 诊断检查 standalone、HTTPS、安全存储、Service Worker 和脚本桥接状态。
- 日志导出 JSON；最多保留 300 条。
- Service Worker 缓存工作台静态资源。
- 已加入 GitHub Actions 工作流：推送到 `main` 后自动部署 GitHub Pages。
- Safari 用户脚本适配器已预填本仓库的 GitHub Pages origin。

## 用 iPhone 上传到现有 GitHub 仓库
目标仓库：<https://github.com/r7c62pmwmg-creator/douyin-fullscreen-pwa>

**不要把 ZIP 文件本身直接上传到仓库。** 请先在 iPhone「文件」App 中解压 ZIP，再把解压后的项目文件上传。

1. 下载并解压本 ZIP。
2. 在 Safari 打开上面的 GitHub 仓库并登录。
3. 进入仓库的 `main` 分支，点 **Add file → Upload files**。
4. 上传解压目录里的项目内容：`index.html`、`styles.css`、`app.js`、`manifest.webmanifest`、`sw.js`、`README.md`、`BRIDGE_PROTOCOL.md`、`douyin-pwa-bridge.user.js` 和 `icons` 目录。
5. **还必须创建 GitHub Actions 工作流文件**：如果 iPhone 上传界面没有显示或无法上传 `.github` 隐藏目录，在仓库页面点 **Add file → Create new file**，文件名完整填写：
   `.github/workflows/deploy-pages.yml`
   然后把本项目同路径下 `deploy-pages.yml` 的全部内容粘贴进去并提交。
6. 在页面底部选择提交到 `main`，点击 **Commit changes**。
7. 打开仓库 **Actions**，等待 **Deploy to GitHub Pages** 工作流变为绿色成功。
8. 打开 **Settings → Pages**，确认部署来源为 **GitHub Actions**。

部署成功后的预期网址：
<https://r7c62pmwmg-creator.github.io/douyin-fullscreen-pwa/>

在 Actions 成功前，这个网址可能暂时无法访问。本 ZIP 只提供部署配置和网站文件，不代表已经替你上传或发布。

## 安装 PWA
1. 用 iPhone Safari 打开部署成功后的网址。
2. 点分享 → 添加到主屏幕；如果出现「作为网页 App 打开」选项则开启。
3. 从主屏幕图标启动工作台。

## 安装 Safari 用户脚本适配器
`douyin-pwa-bridge.user.js` 是独立诊断适配器，不是 PWA 页面脚本。请在支持 Safari 用户脚本的扩展中安装并启用。适配器已设置本项目的 origin：`https://r7c62pmwmg-creator.github.io`。

## 重要边界与 iOS 限制
- PWA 与 `https://www.douyin.com` 不同源，不能直接读取抖音页面 DOM、video 元素或内部网络请求。
- 当前桥接只传输页面可见性、路由和视频播放状态摘要；不传完整视频 URL、Cookie 或账号信息，也不提供远程执行 JS 或控制播放器的能力。
- PWA 通过 `window.open` 打开抖音并尝试保留 `WindowProxy`。iOS 可能将外链交给 Safari 独立上下文，使 `window.opener` 不可用；这种情况下诊断会显示未连接。必须在真实 iPhone 上验证，不能仅凭部署成功认定桥接成功。
- 若 opener 不可用，后续需改为受控 HTTPS 中继服务，或把诊断 UI 放到抖音页面同源环境中。

## 文件结构
- `index.html`：页面结构与入口。
- `styles.css`：视觉样式和 safe-area 布局。
- `app.js`：状态、持久化、诊断、日志与导航。
- `sw.js`：同源静态资源缓存。
- `manifest.webmanifest`：PWA 安装元数据（相对路径，适配 GitHub Pages 项目子路径）。
- `douyin-pwa-bridge.user.js`：Safari 用户脚本诊断适配器。
- `BRIDGE_PROTOCOL.md`：桥接协议说明。
- `.github/workflows/deploy-pages.yml`：GitHub Pages 自动部署工作流。
