# Cookie Sync

在你管理的两个开发环境之间手动同步 Cookie。输入两个地址，预览差异，只写入勾选项。无需复制 Cookie 值，也无需打开两个页面。

[下载 ZIP](https://github.com/612cs/browser-cookie-sync/releases/latest) · [MIT](LICENSE) · Manifest V3 · 零运行时依赖

![预览中，theme 待覆盖，lang 一致，layout 可新增](docs/preview.png)

## 安装与使用

1. 下载 Release 中的 `cookie-sync-3.0.0.zip` 并解压，或直接 clone 本仓库。
2. 打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。要求 Chrome 119+。
3. 填写源地址和目标地址，例如 `https://dev.example.test/app/` → `http://localhost:3000/app/`。⇅ 可交换方向。路径决定能匹配哪些 Cookie。
4. 点击「预览差异」，按浏览器提示授权。按名称或路径筛选，勾选需要的行。「选中可见项」会追加选择，筛选外的已选项仍会计入确认数量。
5. 核对目标主机和覆盖数量，确认同步。保持弹窗打开直到结果出现，再手动刷新目标页。

**仅在你有权操作、完全信任的环境之间使用。** Cookie 可能代表账号权限。目标服务可收到写入的 Cookie，同一主机的不同端口共享 Cookie。请勿把生产登录态复制到测试服务。普通 HTTP 会明文传输非 Secure Cookie。

## 写入规则

| 预览 | 行为 |
| --- | --- |
| 新增 | 写为目标 host-only Cookie，不扩展到子域 |
| 覆盖 | 同名、同路径的目标 host-only Cookie 内容或属性有变化。默认不勾选 |
| 一致 | 无需写入，不可勾选 |
| 冲突 | 多个源会落到同一键，或目标已有匹配的 Domain Cookie，跳过 |
| 其他跳过项 | 分区、已过期、目标路径不匹配、Secure 需要 HTTPS 等 |

保留 Path、Secure、HttpOnly、SameSite 和有效期。对于 localhost、*.localhost、127.0.0.1 和 [::1]，保留 Secure 并交给浏览器判断。两个地址主机相同时拒绝同步。

预览只比较浏览器对这两个 URL 返回的 Cookie。写入前重新读取选中项，检测到变化时整批停止。多项写入不具备事务性，浏览器拒绝部分写入或弹窗中途关闭时，请重新预览核对。覆盖没有撤销功能。不会同步 localStorage、IndexedDB 或服务端会话，因此写入成功不保证登录成功。

## 权限与隐私

- `cookies` 用于预览与写入。[站点权限](https://developer.chrome.com/docs/extensions/reference/api/permissions)在预览时按协议和主机申请，范围包含该主机的所有路径和端口。浏览器可能保留授权。
- `storage.local` 仅记住最近 10 个成功同步的地址 origin（协议、主机、端口）。下次如需特定路径，请重新填写。升级时仅迁移上一次地址对，丢弃旧路径、查询参数及旧开关。
- 无后台进程、内容脚本、遥测或外部请求。扩展不显示、记录或导出 Cookie 值。「清除记录与授权」会清除扩展地址记录并请求撤销站点权限，已写入的 Cookie 会保留。

## 开发

直接修改源码，在扩展管理页重新加载。使用 Node.js 22 运行 `npm test`，无需安装依赖。手工验证请使用独立 profile 和虚构数据，检查授权拒绝、筛选、覆盖、无关项保留、撤销授权后重新预览。提交 issue 时请勿附带真实 Cookie 或内部地址。
