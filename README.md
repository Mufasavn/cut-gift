<p align="center"><img src="assets/cutgift-256.png" width="96" alt="Cut Gift logo"></p>

<h1 align="center">Cut Gift</h1>

<p align="center">Công cụ cắt ảnh GIF chạy trên máy: dán link GIF → chọn vùng → tải về, <b>giữ nguyên chất lượng</b>.</p>

## Tải về

Vào mục **[Releases](../../releases/latest)**, tải `CutGift.exe` và nhấn đúp để chạy (Windows 10/11, không cần cài gì).
Trình duyệt sẽ tự mở `http://localhost:8787`. Giữ cửa sổ đen mở trong lúc dùng.

> Exe không có chữ ký số nên Windows SmartScreen có thể cảnh báo: bấm **More info → Run anyway**.

## Tính năng

- **Dán link GIF**: link trực tiếp `.gif`, hoặc trang Giphy / Tenor; cũng có thể kéo-thả hay mở file `.gif` trên máy.
- **Cắt không mất chất lượng**: giữ nguyên bảng màu và từng điểm ảnh của mọi khung hình, tốc độ, số lần lặp và độ trong suốt.
- **Chọn vùng cắt**: kéo chuột, kéo các góc, nhập số pixel, tỉ lệ 1:1 / 4:3 / 3:4 / 16:9 / 9:16 / gốc, phím mũi tên để dịch.
- **Nhớ vùng cắt** lần trước và tự áp dụng cho ảnh mới (theo tỉ lệ nếu khác kích thước).
- **Xuất MP4 cho Facebook**: phóng to lên ~1080 px, H.264 bitrate cao, kéo dài ≥ 3/6/10 giây — đăng lên Facebook nét hơn nhiều so với GIF.
- **Lịch sử**: lưu link gốc và file đã tải, 5 mục/trang; tải lại, mở lại với đúng vùng cắt, copy link, xoá.

## Chạy từ mã nguồn

Cần [Node.js](https://nodejs.org) 22+.

```powershell
node server.js
```

## Tự build `CutGift.exe`

```powershell
npm install
npm run build
```

File ra ở `dist\CutGift.exe` (Node single executable, đã gắn icon).

## Cấu trúc

| File | Vai trò |
| --- | --- |
| `server.js` | Máy chủ local: phục vụ giao diện, tải GIF từ link (tránh lỗi CORS) |
| `public/gifcrop.js` | Cắt GIF giữ nguyên điểm ảnh |
| `public/mp4export.js` | Xuất MP4 bằng WebCodecs |
| `public/app.js` | Giao diện cắt, nhớ vùng cắt, lịch sử |
| `build.js` | Đóng gói thành exe |

## Thư viện bên thứ ba

- [omggif](https://github.com/deanm/omggif) — MIT, © Dean McNamee
- [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) — MIT, © Vanilagy

## Giấy phép

[MIT](LICENSE) © 2026 Mufasavn
