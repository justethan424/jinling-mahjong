# 金陵麻将 · 南京麻将横屏手机 APP

基于 Node.js 权威服务端的南京麻将游戏，支持人机对战与局域网/公网真人联机，界面按手机横屏设计，可安装为 PWA 或打包成 Android APK。

## 特性

- **标准南京麻将规则**：144 张含春夏秋冬梅兰竹菊 8 张花牌，不可吃，可碰/明杠/暗杠/加杠/补花；支持自定义开关（缺一门、258 将、七对、花牌成套加分、每花分值、起胡花数等）
- **随机与防作弊**：服务端 `crypto.randomInt` 执行 Fisher-Yates 洗牌、掷骰定牌墙、权威发牌与胡牌校验；客户端仅能看到自己的手牌
- **横屏拟真牌桌**：Canvas 绘制绿色立体牌墙、象牙白麻将牌、中央信息台、两侧头像与硬花标签；支持点选/上滑出牌、滑动切牌、震动反馈
- **人机 + 联机**：3 位 AI 向听数决策；快速匹配、6 位房间码邀请好友，SSE 实时同步
- **结算明细**：胡的哪张牌、自摸/点炮、总花数与每花折算、番型拆解、花牌明细、杠分流水、四家本局与累计输赢

## 本地运行

```bash
npm install
npm start        # 默认监听 0.0.0.0:3000，控制台打印局域网地址
npm test         # 17 项规则/集成/HTTP 端到端测试
```

手机与电脑连接同一 Wi-Fi，在浏览器打开 `http://<电脑局域网IP>:3000`，选择「添加到主屏幕」即可全屏横屏运行；大厅「🌐 服务器」可手动切换服务器地址。

## 构建 Android APK

本机需 JDK 17 + Android SDK：

```bash
npm run apk      # 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

或使用 GitHub Actions：推送到 `main` 分支会自动触发 `Build Android APK` 工作流，可在 Artifacts 下载 `jinling-mahjong-apk`。

## 目录结构

- `shared/rules.js` — 牌库、洗牌、胡牌判定、番型与花牌计分
- `server/` — 权威房间状态机、AI 决策、HTTP/SSE 服务
- `public/` — 横屏 Canvas 牌桌、PWA 清单与前端交互
- `android/` — Capacitor 8 Android 原生工程
- `tools/push-to-github.js` — 通过 GitHub API 推送的辅助脚本
