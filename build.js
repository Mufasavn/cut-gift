// Build dist/CutGift.exe as a Node single executable with the app icon.
// Usage: npm install && npm run build
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const dist = path.join(root, "dist");
const exe = path.join(dist, "CutGift.exe");
const blob = path.join(dist, "sea-prep.blob");
const pkg = require("./package.json");

fs.mkdirSync(dist, { recursive: true });

console.log("1/4 Đóng gói ứng dụng…");
execFileSync(process.execPath, ["--experimental-sea-config", "sea-config.json"], { cwd: root, stdio: "inherit" });

console.log("2/4 Sao chép node.exe…");
fs.copyFileSync(process.execPath, exe);

(async () => {
  console.log("3/4 Gắn icon và thông tin…");
  const rcedit = require("rcedit"); // pinned 4.0.1 (2023)
  await rcedit(exe, {
    icon: path.join(root, "assets", "cutgift.ico"),
    "file-version": pkg.version,
    "product-version": pkg.version,
    "version-string": {
      ProductName: "Cut Gift",
      FileDescription: "Cut Gift - cắt ảnh GIF",
      OriginalFilename: "CutGift.exe",
      InternalName: "CutGift",
    },
  });

  console.log("4/4 Nhúng ứng dụng vào exe…");
  const { inject } = require("postject");
  await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(blob), {
    sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  });
  fs.unlinkSync(blob);
  console.log("\nXong: " + exe);
})().catch((e) => { console.error("Build thất bại:", e); process.exit(1); });
