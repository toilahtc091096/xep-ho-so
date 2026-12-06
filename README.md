# Xếp hồ sơ visa

Thả ảnh giấy tờ tải từ Zalo vào, AI đọc từng giấy, công cụ tự xếp thành hồ sơ và đặt tên file theo
[QUY_TAC_DOI_TEN_FILE.md](QUY_TAC_DOI_TEN_FILE.md). Người dùng kiểm tra, sửa tên trực tiếp, rồi đẩy lên R2.

Cài lên VPS, cập nhật bản mới, quản lý tài khoản bằng dòng lệnh: xem [DEPLOY.md](DEPLOY.md).

## Chạy lần đầu

Cần Node 22.13 trở lên.

1. `npm install`
2. Chép `.env.example` thành `.env`, điền key GPT và R2.
3. `npm start`, rồi mở http://localhost:3000

Lần chạy đầu, công cụ tạo tài khoản `admin` và in mật khẩu ra cửa sổ (hoặc dùng `ADMIN_PASSWORD` trong `.env`).
Vào mục **Tài khoản** để đổi mật khẩu và thêm nhân viên. Sửa `.env` xong phải chạy lại.

**Cho nhân viên máy khác dùng:** đặt `HOST=0.0.0.0`. Nên chạy sau HTTPS (ví dụ Cloudflare Tunnel) và đặt
`COOKIE_SECURE=1`, vì ảnh là hộ chiếu và căn cước của khách. Không có HTTPS thì chỉ nên dùng trong mạng nội bộ.

**Sao lưu:** mọi ảnh và dữ liệu nằm trong `data/`. Tắt công cụ rồi chép thư mục này.

## Cách dùng

1. **Ảnh**: tạo đợt, thả ảnh hoặc cả thư mục. Một đợt có thể ra nhiều hồ sơ (ví dụ mẹ và con).
2. **Người và quan hệ**: kiểm tra ai xin visa, ai mời, ai đi cùng, quan hệ, loại visa, miền.
3. **Hồ sơ**: sửa tên, kéo thả, xem cảnh báo, tải ZIP hoặc đẩy lên R2.
   Kéo file sang ô khác là thêm bản sao, file cũ giữ nguyên. Kéo lên file khác trong cùng ô là đổi chỗ hai tên.
   Khi đang kéo, một thanh hiện ra với ba hàng: Thêm bản sao, Chuyển hẳn, Bỏ khỏi hồ sơ.

Cần cắt hộ khẩu nhiều người hoặc chữ ký: bấm vào ảnh, chọn **Cắt ảnh**, khoanh vùng.

## Word và Excel

Thả Word, Excel ở bước 1 hoặc vào ô bất kỳ đều được chuyển sang PDF. Máy chạy công cụ phải có Microsoft Office (đang dùng) hoặc LibreOffice
(đặt `SOFFICE_PATH` trong `.env` nếu cài chỗ khác). Với Excel: lấy mọi sheet đang hiện, dồn các cột vừa 1 trang ngang, nới ô bị che chữ.
Hàng, cột, sheet đang ẩn thì không in. File có mật khẩu không chuyển được.

## Quyền

| | Nhân viên | Quản trị |
| --- | --- | --- |
| Đợt, ảnh, hồ sơ | Của mình | Tất cả |
| Xoá đợt | Không | Có |
| Lịch sử sai | Của mình | Tất cả |
| Tài khoản | Đổi mật khẩu của mình | Thêm, sửa, khoá, xoá, đổi quyền, đặt lại mật khẩu |

## Lịch sử sai

Khi đẩy hồ sơ lên R2, công cụ so bản cuối với gợi ý ban đầu (tên, loại giấy, chủ giấy, quan hệ, thêm hoặc bỏ file) và ghi lại gợi ý sai,
bản đã sửa và nguyên nhân. Các bước sửa giữa chừng không ghi; sửa về đúng gợi ý thì không có dòng nào. Dữ liệu này để người phụ trách sửa quy tắc;
công cụ **không** tự học từ nó.

| Nguyên nhân | Sửa ở đâu |
| --- | --- |
| AI nhận sai loại giấy | `PROMPT` trong `server/ai.js` |
| AI đọc đúng, quy tắc xếp sai; sai số thứ tự | `buildOne` trong `server/naming.js` |
| Suy sai quan hệ | `buildRelations` trong `server/people.js` |

## Phí AI

Trang đầu hiện phí GPT của từng đợt, tháng này, tháng trước và tổng. Nhân viên thấy phí của mình, quản trị thấy tất cả.
Công cụ lấy số token thật OpenAI trả về sau mỗi lần đọc, nhân với bảng giá trong `server/cost.js`, đổi theo `USD_VND`.
Sửa tên, xếp lại, đẩy R2 không gọi GPT nên không tốn phí AI. Xoá đợt thì phí vẫn tính vào tổng.
Số này là ước tính (chưa gồm thuế, và lần gọi bị đứt mạng có thể vẫn bị tính tiền); hoá đơn OpenAI là số cuối.

## R2

File nằm ở `<R2_PREFIX><tên thư mục>/<tên file>`. Tên thư mục không có dấu và dấu cách.
Đổi tên sau khi đã đẩy thì bấm **Cập nhật R2**: công cụ đẩy đủ tên mới rồi mới xoá tên cũ.
Công cụ chỉ xoá file do chính nó đẩy lên. Xoá đợt trong công cụ không xoá file trên R2, trừ khi tích "Xoá luôn các hồ sơ đã đẩy lên R2".

Hồ sơ đã đẩy có nút **Quản lý trên R2**: xem những gì đang thật sự nằm trong thư mục trên R2 và so với hồ sơ.
Ở đó làm được, và mỗi việc áp dụng lên R2 ngay:

- **Xem** từng file trên R2.
- **Đổi tên**: đổi trong hồ sơ rồi đẩy tên mới, xoá tên cũ. Các thay đổi khác đang chờ cũng lên cùng.
- **Xoá** 1 file: xoá trên R2 và bỏ khỏi hồ sơ. File không do công cụ đẩy cũng xoá được, có hỏi lại.
- **Thêm file**: chọn ô, chọn ảnh có sẵn hoặc tải từ máy, bấm "Xong" là đẩy lên.
- **Xoá cả hồ sơ trên R2**: hồ sơ trong công cụ giữ nguyên, đẩy lại được. Muốn xoá cả file lạ trong thư mục thì tích thêm.

## Điểm đã chốt, khác hoặc rõ hơn file quy tắc

- `duoi18_dc2`: bố hoặc mẹ còn lại không đi cùng thì dùng giấy cam kết hoặc uỷ quyền.
- `tt_cha`, `tt_me`, `vo_chong`, `con_`: dùng được căn cước hoặc hộ chiếu, không chỉ phần cắt từ hộ khẩu.
- Người mời là bố hoặc mẹ: hộ chiếu (cũ và mới) và tờ khai visa của người còn lại đặt vào `qkhac_`, trước giấy kết hôn.
- Chữ ký người mời: có thư mời thì công cụ tự cắt chữ ký ở cuối thư, đặt `qchuki_goc` (S2: `schuki_goc`). Không có thư mời thì dùng ảnh
  người mời tự ký hoặc tự viết tên trên giấy, đặt `qchuki` (`schuki`). Không tạo chữ ký từ tên in trên CCCD, hộ chiếu.
- Ô `info` có ở mọi loại visa: Word, Excel, ảnh đưa vào được chuyển sang PDF và đổi tên thành `info.pdf`, 1 file mỗi hồ sơ. File thả thẳng vào ô này không cho AI đọc.
- Số `_1` không bắt buộc, nhưng tên do công cụ sinh thì có.
- Cùng một giấy gửi nhiều lần thì dùng ảnh gửi sau. Mỗi hồ sơ 1 ảnh thẻ.

## Mã nguồn

| File | Việc |
| --- | --- |
| `server/ai.js` | Gọi GPT đọc giấy. Không đặt tên |
| `server/people.js` | Gộp người, chủ giấy, quan hệ |
| `server/naming.js` | Đặt tên, đối chiếu nội dung, phân tích nguyên nhân sai |
| `server/index.js` | API, kiểm quyền |
| `server/convert.js`, `office2pdf.ps1` | Word, Excel, ảnh sang PDF |
| `server/preview.js`, `pdfpage.mjs` | Ảnh xem trước của PDF |
| `server/signature.js` | Tìm và cắt chữ ký trên thư mời |
| `server/r2.js`, `auth.js`, `mistakes.js`, `db.js` | R2, đăng nhập, lịch sử sai, SQLite |
| `src/file_check.js`, `rules.json` | Bộ quy tắc gốc, không sửa |

Chạy test: `npm test`
