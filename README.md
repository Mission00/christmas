# 冬日来信

一个可配置的动画工作室，提供 3D 圣诞树和 3D 粒子爱心两种模板。选择动画类型，上传回忆照片和背景音乐，填写祝福后生成二维码。扫码者会在独立观看页看到发布时保存的作品。

「祝福字号」可按 60%–150% 同时调整标题和寄语。制作页会即时预览，保存后字号会随作品发布。

## 本地运行

需要 Node.js 20 或更新版本。

```powershell
npm.cmd ci
npm.cmd start
```

打开 `http://localhost:3000/`。服务会打印可用的局域网地址。同一网络的手机可用它查看作品，摄像头手势需要安全的浏览器上下文，例如 HTTPS 或电脑上的 localhost。

每份作品可添加 8 张照片和 4 张备选背景。图片支持 JPG、PNG 或 WebP，每张最多 5 MB。每张照片可单独设置拍立得相框和最多 120 字的说明。电脑端和移动端可分别选择并预览背景，移动端也可以沿用电脑端的背景。背景音乐可选内置《冬夜铃声》、自定义 MP3 / M4A / WAV / OGG（最多 15 MB），或静音。

扫码观看页会铺满视口。点击场景可切换粒子散开和聚合，也会短暂显示操作按钮。开启手势后，张手散开，握拳聚合。两种形态都可以用拇指和食指捏合，按上传顺序放大一张照片。松手后照片收回，下次捏合看下一张，最后一张之后从第一张重新开始。散开时可以转动手腕来改变场景朝向。点按照片会在屏幕中央展示拍立得预览，说明文字居中显示在照片下方。

爱心作品打开时粒子处于散开状态。握拳或点击聚合按钮后，粒子会由下往上聚成爱心，再依次放出前景和后景烟花，并在画面中央显示粒子祝福。祝福字体为 Ma Shan Zheng 和 Instrument Serif，字体许可随资源提供。[Ma Shan Zheng](https://github.com/googlefonts/mashanzheng) · [Instrument Serif](https://github.com/Instrument/instrument-serif)

页面加载完成后会提前下载手势识别资源，点击开启手势时才请求摄像头权限。手势识别使用 Google 的轻量手掌检测和手部关键点模型。`scripts/pack-hand-lite.py` 从原版 Tasks 模型复制匹配的预处理元数据，然后将轻量权重打包到 `public/assets/hand-landmarker-lite.task`。浏览器在本地运行模型，首次下载后可缓存七天。[Google MediaPipe 模型说明](https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/hands.md)

## 公网服务

| 环境变量 | 含义 | 本地默认值 |
| --- | --- | --- |
| `HOST` | Node.js 监听地址 | `0.0.0.0` |
| `PORT` | Node.js 监听端口 | `3000` |
| `PUBLIC_BASE_URL` | 二维码使用的公网协议和主机名，例如 `https://example.com` | 当前请求或局域网地址 |
| `BASE_PATH` | 反向代理挂载路径，例如 `/christmas` | 空 |
| `DATA_DIR` | 作品和上传文件的持久化目录 | `data/` |
| `STUDIO_PASSWORD` | 进入管理页、上传素材和管理历史所需的口令 | 本地可留空，配置公网地址后必填 |

反向代理需保留 `BASE_PATH`，并允许至少 76 MiB 的上传。启用管理口令后，管理页会先显示登录页面，上传接口在读取素材前校验管理会话。持有二维码的访客可以直接观看作品。每次新建并保存会生成新的作品 ID 和二维码。作品记录可打开任意已保存的作品、查看二维码、修改或删除。修改沿用原二维码，删除后扫码链接失效。收件人备注只出现在管理端。备份 `DATA_DIR` 可以保留已有作品。

部署时，将 `package.json`、`package-lock.json`、`server.mjs` 和 `public/` 放在同一目录，执行 `npm ci --omit=dev` 安装依赖，再用 `npm start` 启动服务。通过服务环境注入 `STUDIO_PASSWORD`，并将 `DATA_DIR` 指向可持久化的目录。

## 新增动画模板

在 `public/templates/catalog.js` 注册模板信息，在 `public/app.js` 注册对应的延迟加载入口。模板导出 `mount(container, ornaments, onTap)`，可以使用 `public/templates/particle-scene.js` 共用粒子、照片、手势和场景清理逻辑。编辑器从模板目录生成类型选择。作品配置保存模板 ID、版本和媒体引用，制作页与观看页共用渲染逻辑。

粒子聚散和照片挂饰的交互参考 [Grand Luxury Tree](https://github.com/electronicminer/gesture-Christmas_tree-3d_with_photo)。冬夜背景由 ImageGen 生成，内置音乐由 `scripts/winter-bells.mjs` 合成，手部识别模型来自 [MediaPipe Hand Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker)。
