/* 同步前端资源并构建 Android Debug APK */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const androidDir = path.join(root, 'android');
if (!fs.existsSync(androidDir)) {
  console.error('未找到 android 工程，请先运行: npx cap add android');
  process.exit(1);
}

function run(cmd, args, cwd) {
  console.log('>', cmd, args.join(' '));
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status || 1);
}

run('npx', ['cap', 'sync', 'android'], root);
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(gradlew, ['assembleDebug'], androidDir);

const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (fs.existsSync(apk)) {
  console.log('\nAPK 构建成功：' + apk);
} else {
  console.error('未找到 APK 输出');
  process.exit(1);
}
