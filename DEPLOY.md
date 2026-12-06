# Deploy lên VPS Windows

Dành cho người cài và cập nhật công cụ trên VPS Windows Server. Mọi lệnh chạy trong **PowerShell mở bằng "Run as administrator"**.

Tóm tắt: cài lần đầu theo mục 1 đến 6. Những lần sau chỉ cần chạy `deploy\deploy.ps1` (mục 7).

## 1. Cài phần mềm

1. **Node.js 22 LTS** (cần 22.13 trở lên): tải bản Windows Installer (.msi) ở https://nodejs.org. Kiểm tra bằng `node -v`.
2. **Git for Windows**: https://git-scm.com/download/win.
3. **NSSM**, để chạy công cụ thành Windows Service: tải ở https://nssm.cc/download, giải nén, rồi chép `win64\nssm.exe` vào `C:\nssm\nssm.exe`.
4. Không bắt buộc, để chuyển Word và Excel sang PDF: Microsoft Office hoặc LibreOffice (https://www.libreoffice.org). Không có cả hai thì thả Word, Excel sẽ báo lỗi, người dùng phải lưu file thành PDF trước.

Cài xong thì mở lại PowerShell để nhận lệnh `node` và `git`.

## 2. Lấy mã

Repo để Private nên VPS cần quyền đọc khi `git clone` và `git pull`. Tạo một **deploy key** chỉ đọc:

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\id_ed25519 -N '""'
Get-Content $HOME\.ssh\id_ed25519.pub
```

Dán dòng vừa in vào GitHub: repo → Settings → Deploy keys → Add deploy key. Không tick "Allow write access". Sau đó lấy mã:

```powershell
git clone git@github.com:toilahtc091096/xep-ho-so.git C:\xep-ho-so
cd C:\xep-ho-so
npm ci --omit=dev
```

Lần clone đầu, máy hỏi có tin `github.com` không. Gõ `yes`.

Luôn chạy `git pull` và deploy bằng chính tài khoản Windows đã clone. Đổi tài khoản khác thì git có thể báo "dubious ownership".

## 3. File .env

```powershell
copy .env.example .env
notepad .env
```

Những dòng cần điền:

| Biến | Giá trị trên VPS |
| --- | --- |
| `HOST` | `127.0.0.1` nếu có web server HTTPS phía trước (mục 5). `0.0.0.0` nếu chỉ dùng trong mạng nội bộ |
| `PORT` | `3000`, hoặc cổng khác nếu đã có chương trình dùng |
| `COOKIE_SECURE` | `1` khi chạy sau HTTPS |
| `OPENAI_API_KEY` | key GPT |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | key R2 |
| `R2_BUCKET_PHONG`, `R2_BUCKET_HAI`, `R2_BUCKET_TAI` | bucket của từng nhà. Thêm nhà mới: thêm dòng `R2_BUCKET_<TÊN>` |
| `ADMIN_USER`, `ADMIN_PASSWORD` | tài khoản admin đầu tiên. Bỏ trống mật khẩu thì xem mục 6 |

Không đưa `.env` lên git. Sửa `.env` xong phải chạy lại: `Restart-Service xep-ho-so`.

**Chuyển dữ liệu từ máy cũ:** dừng công cụ ở máy cũ, rồi chép cả thư mục `data\` sang `C:\xep-ho-so\data\`.

## 4. Chạy thành Windows Service

```powershell
cd C:\xep-ho-so
powershell -ExecutionPolicy Bypass -File deploy\install-service.ps1
```

Script tạo service `xep-ho-so`. Service tự chạy khi bật VPS, tự chạy lại sau 5 giây khi bị lỗi, và ghi log vào `data\logs\` (mỗi file tối đa 10 MB).

Kiểm tra: `Get-Service xep-ho-so` phải ra `Running`. Mở trình duyệt trên VPS vào http://localhost:3000.

## 5. HTTPS

Ảnh trong công cụ là hộ chiếu và căn cước của khách, nên chỉ mở ra Internet qua HTTPS. Chọn một trong hai cách:

- **Cloudflare Tunnel** (dễ nhất, không cần mở cổng): cài `cloudflared` cho Windows, tạo tunnel trỏ về `http://127.0.0.1:3000` theo hướng dẫn của Cloudflare.
- **Caddy**: tải `caddy.exe` ở https://caddyserver.com. Tạo file `C:\caddy\Caddyfile`:
  ```
  hoso.ten-mien-cua-ban.vn {
    reverse_proxy 127.0.0.1:3000
    request_body {
      max_size 60MB
    }
  }
  ```
  Dòng đầu chỉ ghi tên miền, không có `http://` và không có cổng. Chạy Caddy thành service bằng NSSM, có ghi log ra file:
  ```powershell
  C:\nssm\nssm.exe install caddy C:\caddy\caddy.exe run --config C:\caddy\Caddyfile
  C:\nssm\nssm.exe set caddy AppDirectory C:\caddy
  C:\nssm\nssm.exe set caddy AppStderr C:\caddy\caddy.log
  New-NetFirewallRule -DisplayName "Caddy HTTP/HTTPS" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow
  Start-Service caddy
  ```
  Trỏ tên miền về IP của VPS trước. Mở cổng 80 và 443 cả ở tường lửa của nhà cung cấp VPS, nếu có. Sửa Caddyfile xong thì chạy `Restart-Service caddy`.

Dù chọn cách nào cũng không mở cổng 3000 ra Internet. Mở công cụ bằng `https://tên-miền`, không kèm `:3000`.

**Trình duyệt báo `ERR_SSL_PROTOCOL_ERROR`:** xem `Get-Content C:\caddy\caddy.log -Tail 50` rồi so với bảng dưới.

| Thấy gì | Nguyên nhân | Sửa |
| --- | --- | --- |
| Địa chỉ có `:3000` | Vào thẳng Node, Node không có HTTPS | Bỏ `:3000` |
| `timeout during connect`, `connection refused` | Cổng 80 hoặc 443 bị chặn | Mở cổng trên Windows Firewall và ở nhà cung cấp VPS |
| `address already in use`, `Only one usage of each socket address` | IIS hoặc chương trình khác giữ cổng 80/443 | `Get-NetTCPConnection -LocalPort 80,443 -State Listen` để xem. Nếu là IIS: `Stop-Service W3SVC; Set-Service W3SVC -StartupType Disabled` |
| `NXDOMAIN`, hoặc IP sai | Tên miền chưa trỏ về VPS | So `Resolve-DnsName <tên-miền>` với IP của VPS, sửa ở trang DNS (DuckDNS) |
| `too many certificates`, `rateLimited` | Xin chứng chỉ lỗi quá nhiều lần | Sửa xong nguyên nhân rồi chờ khoảng 1 giờ |

Caddy lấy chứng chỉ xong thì log có dòng `certificate obtained successfully`.

## 6. Tài khoản

Lần chạy đầu, công cụ tạo admin theo `ADMIN_USER` / `ADMIN_PASSWORD`. Nếu để trống mật khẩu, công cụ tạo mật khẩu và ghi vào `data\logs\server.out.log`.

Quản lý tài khoản bằng một trong hai cách:

- **Trên web:** đăng nhập admin, vào mục **Tài khoản**. Thêm, sửa (tên đăng nhập, họ tên, quyền), đặt lại mật khẩu, khoá và xoá đều ở đây.
- **Trên VPS:** chạy trong `C:\xep-ho-so`, server đang chạy cũng được. Cách này dùng được cả khi quên mật khẩu admin.

```powershell
cd C:\xep-ho-so
node scripts\user.js list
node scripts\user.js add sep admin --name "Tên sếp"
node scripts\user.js add lan.nv staff --name "Nguyễn Thị Lan"
node scripts\user.js edit lan.nv --name "Lan" --role admin
node scripts\user.js passwd lan.nv
node scripts\user.js lock lan.nv
node scripts\user.js unlock lan.nv
node scripts\user.js delete lan.nv --to sep
```

- Không ghi `--password` thì script tự tạo mật khẩu và in ra một lần.
- `passwd`, `lock` và `delete` đăng xuất người đó ở mọi máy ngay.
- `delete` cần `--to`: mọi đợt, lịch sử sai và phí AI của người bị xoá chuyển sang người nhận. Nếu chỉ muốn tạm ngừng thì dùng `lock`.
- Luôn phải còn ít nhất 1 admin đang hoạt động.

| | staff (nhân viên) | admin (quản trị) |
| --- | --- | --- |
| Đợt, ảnh, hồ sơ | Chỉ của mình | Xem, sửa mọi đợt của mọi người |
| Xoá đợt | Không | Có |
| Lịch sử sai, phí AI | Của mình | Của tất cả |
| Tài khoản | Đổi mật khẩu của mình | Thêm, sửa, khoá, xoá mọi tài khoản |

## 7. Cập nhật bản mới

Ở máy dev, đẩy code lên nhánh `main`. Sau đó trên VPS chạy:

```powershell
cd C:\xep-ho-so
powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1
```

Script lần lượt:

1. Kiểm tra trên VPS không có file mã nào bị sửa tay.
2. Dừng service.
3. Sao lưu `data\app.db` vào `data\backup\`, giữ 10 bản gần nhất.
4. `git pull` nhánh `main`.
5. `npm ci`.
6. Chạy lại service, rồi kiểm tra service có chạy không.

Nếu lỗi giữa chừng, script cố chạy lại service bằng mã đang có và in 30 dòng log lỗi cuối. Lúc cập nhật, công cụ ngừng khoảng 10 đến 30 giây.

**Quay lại bản trước** khi bản mới lỗi:

```powershell
cd C:\xep-ho-so
Stop-Service xep-ho-so
git log --oneline -5            # chọn mã bản cũ
git checkout <mã-bản-cũ>
npm ci --omit=dev
Start-Service xep-ho-so
```

Sửa xong thì chạy `git checkout main`, rồi deploy lại như thường. Nếu cần trả cả dữ liệu về trước lúc cập nhật, chép bản trong `data\backup\` đè lên `data\app.db` trong lúc service đang dừng.

## 8. Theo dõi và sao lưu

```powershell
Get-Service xep-ho-so                                         # đang chạy không
Get-Content C:\xep-ho-so\data\logs\server.out.log -Tail 50 -Wait   # log trực tiếp
Get-Content C:\xep-ho-so\data\logs\server.err.log -Tail 100        # lỗi gần nhất
Restart-Service xep-ho-so                                     # chạy lại
```

Mọi ảnh và dữ liệu nằm trong `C:\xep-ho-so\data\`. Cần sao lưu cả thư mục này ra ngoài VPS định kỳ. Bản sao lưu `app.db` mà deploy tạo ra chỉ có cơ sở dữ liệu, không có ảnh. Vì là giấy tờ khách, phải mã hoá bản sao lưu hoặc để ở nơi chỉ người phụ trách vào được. Chỉ cho tài khoản quản trị Windows vào thư mục `C:\xep-ho-so`.
