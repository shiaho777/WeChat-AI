# WeChat-AI

Small iPhone 是一款微信风格的 AI 社交应用。你可以用自己的身份添加角色，和他们私聊、组群、发朋友圈，也可以让同一个世界里的角色相互认识。聊天记录和世界存档保存在当前设备上。

## 在本地运行

使用 Node.js 22.18 或更高版本和 pnpm 9.1.3。在仓库根目录安装依赖并启动网页版。

```sh
pnpm -r install --frozen-lockfile
pnpm dev:web
```

打开终端显示的地址，进入 `/wechat`。首次使用时可以设置自己的身份、连接模型，再添加一位好友。

如果需要服务端模型接口或离线托管，在另一个终端运行 `pnpm dev:api`，默认端口为 9000。服务端模型密钥可通过 `packages/api/.env` 中的 `OPENAI_apiKey` 设置。请勿将密钥写入前端配置或提交到仓库。

网页版、服务端和共享逻辑分别位于 [web](packages/web)、[api](packages/api) 和 [shared](packages/shared)。移动端工程见 [Android](packages/android) 和 [iOS](packages/ios)。

## 角色市场

这里收录微信小手机的社区角色和多人世界。每个作品都可以先预览、试聊，再决定添加一位好友还是整个世界。

### 认识新朋友

进入「发现 → 角色市场」，搜索作品名、作者、世界、角色或分享码。网络不便时也可以下载 JSON 文件，在「导入」里打开。

试试 [河岸唱片行](packs/riverbank-records.json)。初音给乐队拍照，阳生修唱机。他们是唱片行的老熟人。你可以单独加一位，也可以把两人一起加为好友。聊天从空白开始，你们之间发生什么由日常互动决定。分享码是 `riverbank-records`。

### 分享你的作品

在「发现 → 角色市场 → 贡献」里选择角色、预览内容并导出文件。阅读 [贡献指南](CONTRIBUTING.md) 后，提交 Pull Request，或通过 [投稿入口](https://github.com/shiaho777/WeChat-AI/issues/new?template=submit.md) 请维护者协助收录。

Issue、PR 和附件都会公开。上传前先按[试读和隐私清单](CONTRIBUTING.md#投稿前试读)检查人物语气、双方知道的事、个人信息与素材授权。具备本地开发环境时，可先按指南安装依赖，再用 `npm run check:pack -- 文件路径` 只读预检，无需把作品放进仓库。

### 客户端如何获取作品

[V1 公开目录](index.json) 包含作品简介、角色名、关系数和版本摘要。客户端直接读取 GitHub 上 main 分支的目录，在本地完成搜索和筛选。打开详情时按分享码读取 `packs/<分享码>.json` 并校验 SHA-256。目录和角色包都不需要登录，仓库不接收试聊消息、模型密钥或好友记录。

[V2 目录](v2/index.json) 与 V1 独立，使用稳定成员 ID、标签、内容更新时间和按需封面。旧客户端仍可使用 V1 入口。创作者可用 `npm run preview -- 文件路径` 在本机核对导出内容，具体规则见[贡献指南](CONTRIBUTING.md#双版本发布)。

## 项目来源

应用基于 [Fake-World](https://github.com/LiangNiang/fake-world) 开发，源码许可见 [LICENSE](LICENSE)。
