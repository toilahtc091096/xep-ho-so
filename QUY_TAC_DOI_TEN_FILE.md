# Quy tắc đổi tên file hồ sơ visa Trung Quốc

Bộ quy tắc này tách từ hệ thống khai visa đang chạy, theo code ngày 2026-12-04. Hệ thống đó đọc **tên file**
để biết file là giấy gì, nên dự án mới phải cho ra đúng các tên dưới đây.

| File | Dùng để làm gì |
| --- | --- |
| `QUY_TAC_DOI_TEN_FILE.md` | Quy tắc đầy đủ cho người đọc |
| `rules.json` | Cùng quy tắc, dạng dữ liệu: tên, loại visa, miền, bắt buộc, giới hạn, cách nhận ra giấy |
| `src/file_check.js` | Kiểm tra tên file và gợi ý tên đúng. Chạy ở trình duyệt và Node, không cần thư viện |
| `test/file_check_cases.js` | Test: `node test/file_check_cases.js` |

## 1. Thông tin cần có trước khi đổi tên

Cùng một tờ giấy có thể mang tên khác nhau tuỳ hồ sơ, nên phải biết trước:

| Thông tin | Giá trị | Ảnh hưởng |
| --- | --- | --- |
| Loại visa | L, M, F, X1, X2, Q1, Q2, S2 | Quyết định bộ tiền tố |
| Miền | Bắc (nhà HAI, PHONG), Nam (nhà TAI) | Giấy dưới 18, giấy người mời từ tờ thứ 3, trang trắng hộ chiếu |
| Người xin visa là ai | Họ tên, ngày sinh | Phân biệt hộ chiếu của họ với hộ chiếu người đi cùng; biết có dưới 18 không |
| Quan hệ (Q1, Q2, S2) | Người mời là gì của người xin visa | Phân biệt giấy quan hệ chính và giấy khác |
| Vị trí trong đoàn (M, F) | Người đầu hoặc người sau | Người sau không cần giấy công ty / trường |
| Chủ doanh nghiệp (M) | Có / không | Chủ doanh nghiệp không có quyết định công tác |

## 2. Quy tắc chung

1. Tên chỉ gồm `a-z A-Z 0-9 _ -`: không dấu tiếng Việt, không dấu cách.
2. Giữ nguyên đuôi file. Đuôi dùng được: `.jpg .jpeg .png .webp .pdf`. Đuôi khác (`.heic`, `.docx`…) phải chuyển định dạng, đổi tên không đủ.
3. Dung lượng: trên 15 MB thì cảnh báo, trên 50 MB thì báo lỗi.
4. Nhiều trang hoặc nhiều tờ: thêm `_1`, `_2`, `_3`… theo thứ tự trang, liên tục, bắt đầu từ 1.
5. Phải có `_` trước số: `cv_1`, không phải `cv1`. **Ngoại lệ**: `duoi18_tt1`, `duoi18_dc1`.
6. Không đặt hai file trùng tên, kể cả khi khác đuôi (`tt_cha.jpg` và `tt_cha.png`).
7. Không có giấy nào thì bỏ qua, không tạo file trống.
8. Mỗi hồ sơ là 1 thư mục, tên kiểu `L30 - NGUYEN VAN A`, `M - NGUYEN VAN A`.

Có hai nhóm file:

- **File cơ bản** giữ tên gốc, chỉ sửa ký tự lạ (mục 3).
- **File có tiền tố** phải đổi về đúng tên (mục 4 và 5).

## 3. File cơ bản: giữ tên gốc

| Giấy | Bắt buộc | Cách nhận ra |
| --- | --- | --- |
| Trang thông tin hộ chiếu của người xin visa | Có | Dòng mã đầu tiên ở chân trang (MRZ) bắt đầu bằng `P` |
| Ảnh thẻ 4x6 nền trắng | Có | Chỉ có mặt và vai, không có trường chữ |
| 2 trang trắng hộ chiếu | Chỉ miền Bắc | Trang ruột không có dấu, tem, chữ viết |
| CT07 / xác nhận cư trú / xác nhận việc làm | Nếu có | Giấy ghi địa chỉ cư trú |
| Visa Trung Quốc cũ, mỗi visa 1 file | Nếu có | MRZ bắt đầu bằng `V`, có `CHN` (trừ `VT`) |
| Giấy phép cư trú / lưu trú Trung Quốc | Nếu có | MRZ bắt đầu bằng `R` hoặc `VT`, có `CHN` |
| Visa nước khác | Nếu có | MRZ bắt đầu bằng `V`, không có `CHN` |

Ví dụ tên hợp lệ: `IMG_2041.jpg`, `scan-01.png`, `ct07.pdf`. Tên có dấu thì bỏ dấu: `Ảnh hộ chiếu (1).jpg` → `Anh_ho_chieu_1.jpg`.

**Tên file cơ bản không được chứa từ khoá.** Hệ thống tách tên theo `_`, `-`, dấu cách rồi so từng từ.
Ví dụ `anh_con.jpg` bị hiểu là giấy của con, `ho_chieu_me.jpg` bị hiểu là giấy của mẹ. Các từ khoá:

| Bị hiểu là | Từ hoặc cụm từ trong tên |
| --- | --- |
| Bố | `cha`, `ttcha` |
| Mẹ | `me`, `ttme` |
| Con | `con` |
| Vợ / chồng | `vo_chong`, `thong_tin_vo`, `thong_tin_chong` |
| Thư mời visa M | `thumoi`, `thu_moi`, `invitation` |
| Đăng ký KD Việt Nam | `dkvn`, `dang_ky_vn`, `dang_ky_viet_nam` |
| Đăng ký KD Trung Quốc | `dktq`, `dang_ky_tq`, `dang_ky_trung_quoc` |
| Quyết định công tác | `qdct`, `quyet_dinh_cong_tac` |
| Công việc | `work`, `thong_tin_cong_viec`, `thong_tin_viec`, `cong_viec_hien_tai` |
| Học vấn | `hoc_van`, `trinh_do_hoc_van`, `education`, `edu` |
| Giấy dưới 18 | `duoi18` |

## 4. Tên dùng cho nhiều loại visa

### Người thân, cắt từ hộ khẩu (mọi loại visa, nếu có)

Trang hộ khẩu thường có nhiều người. Cắt mỗi người thân thành 1 file, đặt tên theo quan hệ **với người xin visa**, không theo chủ hộ.

| Tên | Là ai |
| --- | --- |
| `tt_cha` | Bố |
| `tt_me` | Mẹ |
| `vo_chong` | Vợ hoặc chồng |
| `con_1`, `con_2`… | Con, `con_1` lớn tuổi nhất |

- Một người có 2 ảnh: `tt_cha_1`, `tt_cha_2`.
- Không cần cắt phần của chính người xin visa.
- Cắt xong thì bỏ ảnh gốc khỏi thư mục nộp.

### Người đi cùng (L, M, F, X1, X2)

`cv_1`, `cv_2`…: mỗi người 1 file trang thông tin hộ chiếu.

### Người xin visa dưới 18 tuổi (L, Q1, Q2)

**S2 không có giấy `duoi18_`.** Nếu gặp hồ sơ S2 dưới 18 tuổi thì hỏi người phụ trách, không tự đặt tên.

| Miền | Tên | Giấy | Bắt buộc |
| --- | --- | --- | --- |
| Bắc | `duoi18_pay` | Người sẽ thanh toán chuyến đi | Có |
| Bắc | `duoi18_tt1`, `duoi18_tt2`… | Mọi giấy dưới 18 còn lại: khai sinh, bố / mẹ đi cùng, uỷ quyền | Nếu có |
| Nam | `duoi18_ks` | Giấy khai sinh của người xin visa | Có |
| Nam | `duoi18_dc1`, `duoi18_dc2` | Người đi cùng thứ 1, thứ 2 (vd bố, mẹ) | Có |
| Nam | `duoi18_pay` | Người sẽ thanh toán chuyến đi | Nếu có |

- Chỉ đi cùng 1 người thì cần giấy uỷ quyền của người còn lại. Miền Nam đặt vào `duoi18_dc2`; miền Bắc đặt `duoi18_tt` số tiếp theo.
- Miền Bắc tải tối đa 5 file `duoi18_`, tính cả `duoi18_pay`. Nhiều hơn thì ghép bớt thành PDF.
- Miền Bắc vẫn nhận tên kiểu miền Nam (`duoi18_ks`, `duoi18_dc1`…), nhưng dự án mới nên đặt theo kiểu `tt`.

## 5. Tên riêng của từng loại visa

Cột "Số file được tải": số file hệ thống lấy để tải lên, tính theo số thứ tự. Giấy quan trọng nhất phải mang số nhỏ nhất.
"Gộp" nghĩa là mọi file được ghép thành 1 PDF theo số thứ tự.

### L: du lịch

| Tên | Giấy | Bắt buộc | Số file được tải |
| --- | --- | --- | --- |
| `lkhac_1`… | Giấy khác bổ sung cho hồ sơ | Nếu có | 2 |

### M: thương mại

| Tên | Giấy | Của bên nào | Bắc | Nam |
| --- | --- | --- | --- | --- |
| `thumoi` | Thư mời của công ty Trung Quốc | Trung Quốc | 1 | 2 |
| `dktq` | Đăng ký kinh doanh công ty Trung Quốc (营业执照) | Trung Quốc | 1 | 3 |
| `dkvn` | Đăng ký kinh doanh công ty Việt Nam | Việt Nam | 1 | 3 |
| `qdct` | Quyết định cử đi công tác | Việt Nam | 1 | 3 |

- Cần đủ 4 giấy. Nhiều trang: `dktq_1`, `dktq_2`… Miền Bắc chỉ tải 1 file mỗi loại, nên giấy nhiều trang cần ghép thành 1 PDF.
- **Người đi là chủ doanh nghiệp**: không có quyết định công tác. Chép `thumoi` thành thêm một file `qdct` và giữ cả hai. Khai xong, trên trang visa, thay file ở ô "Quyết định công tác" bằng `dkvn`.
- **Người sau trong đoàn**: không cần 4 giấy này, chỉ cần file cơ bản và `cv_`, hộ khẩu nếu có.

### F: trao đổi, học ngắn hạn

| Tên | Giấy | Bắc | Nam |
| --- | --- | --- | --- |
| `fthumoi_1` | Thư mời / giấy tiếp nhận của trường **Trung Quốc** | 1 | 2 |
| `fqddh_1` | Quyết định cử đi học của trường **Việt Nam** | 2 | 2 |

Cần cả 2 loại. Người sau trong đoàn không cần.

### X1 (du học trên 180 ngày), X2 (tối đa 180 ngày)

| Tên | Giấy | Bắc | Nam |
| --- | --- | --- | --- |
| `xnh_1` | Giấy báo nhập học (录取通知书) | 1 | 2 |
| `xjw_1` | Mẫu JW201 / JW202 | 1 | X1: 3, X2: 1 |

Nên có cả 2; bộ kiểm tra chỉ báo lỗi khi thiếu cả hai. Thời gian học trên giấy không khớp loại visa thì phải báo lại cho người làm hồ sơ.

### Q1 (đoàn tụ trên 180 ngày), Q2 (thăm thân tối đa 180 ngày): người mời là công dân Trung Quốc

| Tên | Giấy | Bắt buộc | Bắc | Nam |
| --- | --- | --- | --- | --- |
| `qmoi_1`, `qmoi_2`… | Giấy tờ người mời: CCCD, hộ khẩu, hộ chiếu TQ, visa và dấu nhập cảnh VN | `qmoi_1` | 2 | Gộp |
| `qcm_1`… | Giấy quan hệ **trực tiếp** giữa người mời và người xin visa | `qcm_1` | 4 | Gộp |
| `qthumoi_1`… | Thư mời khách đưa sẵn, đã viết và ký | Nếu có | Gộp | Gộp |
| `qchuki_1` | Chữ ký người mời | Nên có | | |
| `qbaolanh_1` (hoặc `qbl_1`) | Chữ ký người bảo lãnh, ký thay người mời | Nếu có | | |
| `qkhac_1`… | Giấy khác và giấy quan hệ phụ | Nếu có | 4 | 5 |

Đặt tên theo thứ tự `qmoi` → `qcm` → chữ ký → `qkhac` để không sót giấy.

### S2: thăm người nước ngoài đang ở Trung Quốc

| Tên | Giấy | Bắt buộc | Bắc | Nam |
| --- | --- | --- | --- | --- |
| `smoi_1` | Hộ chiếu người mời | Có | `smoi_1` và `smoi_2` | Gộp |
| `smoi_2` | Giấy cư trú / giấy phép ở TQ của người mời | Có | (tính ở dòng trên) | Gộp |
| `smoi_ruot_1` | Giấy của chính người mời, khi `smoi_` là giấy của người khác | Nếu có | | |
| `scm_1`… | Giấy quan hệ **trực tiếp** | `scm_1` | 3 | Gộp |
| `sthumoi_1` | Thư mời khách đưa sẵn | Nếu có | Không dùng | 1 |
| `schuki_1` | Chữ ký người mời | Nên có | Không dùng | |
| `skhac_1`… | Giấy khác và giấy quan hệ phụ | Nếu có | 4 | 5 |

- Ví dụ `smoi_ruot`: chị lấy chồng Trung Quốc mời em. `smoi` là giấy của chồng, `smoi_ruot` là giấy của chị.
- S2 không có chữ ký bảo lãnh và không có giấy `duoi18_`.

### Quy tắc chung của Q1, Q2, S2

**Giấy người mời từ tờ thứ 3.** Miền Nam đặt tiếp `qmoi_3`, `smoi_3`… Miền Bắc chỉ dùng số 1 và 2; tờ thứ 3 trở đi đặt `qkhac_` / `skhac_` với **số trống tiếp theo**.

**Giấy quan hệ chính hay giấy khác** phụ thuộc người mời là ai:

| Người mời là | Giấy quan hệ chính (`qcm_` / `scm_`) | Giấy khác (`qkhac_` / `skhac_`) |
| --- | --- | --- |
| Vợ hoặc chồng | Giấy đăng ký kết hôn: bản TQ, bản VN, bản có đóng dấu | Giấy tờ khác |
| Con | Giấy khai sinh của người con | Đăng ký kết hôn của bố mẹ, giấy tờ khác |
| Bố hoặc mẹ | Giấy khai sinh của người con (người xin visa) | Đăng ký kết hôn của bố mẹ, giấy tờ khác |
| Quan hệ khác | Giấy chứng minh đúng quan hệ đó | Các giấy quan hệ còn lại |

Vì vậy cùng một giấy đăng ký kết hôn có thể là `qcm_` ở hồ sơ này và `qkhac_` ở hồ sơ khác.

**Chữ ký gốc.** Thêm `_goc` ở **cuối tên** (`qchuki_1_goc`) khi ảnh chữ ký rõ, để giữ nguyên nét. Không có `_goc` thì hệ thống vẽ lại nét, hợp với ảnh mờ hoặc nghiêng.

## 6. Lỗi tên thường gặp và cách sửa

| Tên sai | Sửa thành | Lý do |
| --- | --- | --- |
| `cv1` | `cv_1` | Không được nhận là người đi cùng |
| `con1` | `con_1` | Không được nhận là con |
| `duoi18ks`, `duoi_18_ks` | Nam: `duoi18_ks`; Bắc: `duoi18_tt1` | Phải bắt đầu đúng `duoi18_` |
| `smoi_1_ruot` | `smoi_ruot_1` | Bị hiểu là giấy người mời thường |
| `qchuki_goc_1` | `qchuki_1_goc` | `_goc` phải ở cuối |
| `qmoi_1` trong hồ sơ S2 | `smoi_1` | Q dùng tiền tố `q`, S dùng tiền tố `s` |
| `thumoi` trong hồ sơ F / Q / S2 | `fthumoi_1` / `qthumoi_1` / `sthumoi_1` | `thumoi` chỉ dùng cho M |
| `qcm_1`, `qcm_3` | `qcm_1`, `qcm_2` | Đánh số nhảy cóc |

## 7. Gợi ý cách làm cho dự án mới

Phần này là đề xuất kỹ thuật, không phải quy tắc nghiệp vụ đã chốt.

1. Nhận thông tin ở mục 1. Thiếu loại visa, miền, hoặc quan hệ (với Q1, Q2, S2) thì hỏi, không đoán.
2. Đọc nội dung từng file để biết là giấy gì, của ai. Cột `recognize` trong `rules.json` mô tả dấu hiệu nhận ra. Không dựa vào tên cũ.
3. Lọc `rules.json` theo loại visa và miền, rồi chọn dòng khớp. File cơ bản thì chỉ bỏ dấu và tránh từ khoá ở mục 3.
4. Xếp các file cùng tiền tố theo thứ tự trang hoặc độ quan trọng, rồi đánh số từ 1.
5. Không chắc là giấy gì thì để người dùng chọn, không tự đặt tên.
6. Chạy `checkFolder` trên danh sách tên mới. Còn lỗi thì chưa đổi.
7. Cho người dùng xem bảng "tên cũ → tên mới" rồi mới ghi.
8. Ghi sang thư mục mới và giữ bản gốc. Nếu phải đổi tại chỗ, đổi qua tên tạm trước để tránh ghi đè khi hai file hoán đổi tên. Lưu lại bảng tên để hoàn tác.

```js
const { checkFolder } = require('./src/file_check.js');

const result = checkFolder(
  [{ rel: 'IMG_2041.jpg', size: 800000 }, { rel: 'cv1.jpg', size: 500000 }],
  { visa: 'L', house: 'HAI', relation: '' },   // house: HAI, PHONG = miền Bắc; TAI = miền Nam
);
// result.files[i].issues = [{ level: 'err' | 'warn', msg, fix }]   fix = tên gợi ý, không có đuôi
// result.folder = lỗi của cả thư mục: thiếu giấy, nhảy số, vượt giới hạn
// result.errors, result.warns = tổng số lỗi, cảnh báo
```

`fix` là gợi ý cho từng file, có thể trùng với tên đã có. Ví dụ ở miền Bắc, `qmoi_3` được gợi ý `qkhac_3` dù chưa có `qkhac_1`. Phải kiểm tra trùng và đánh số lại trước khi áp dụng.
