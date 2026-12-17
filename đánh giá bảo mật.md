# Đánh giá bảo mật QuayThuongLotes

**Ngày đánh giá** 17/12/2026 · **Phiên bản mã nguồn** `89254e2` · **Điểm tổng thể** 6/10

## Kết luận

Ứng dụng có phân quyền phía máy chủ, chống CSRF và có cơ chế chống quay trùng. Trước khi quay thưởng chính thức, cần ưu tiên kiểm soát tỷ lệ đặc biệt, bảo vệ dữ liệu nhân viên, bắt buộc HTTPS, thu hồi phiên đăng nhập và giữ nguyên thông tin người trúng tại thời điểm quay.

**Chưa khuyến nghị mở trực tiếp ra Internet hoặc dùng cấu hình mặc định cho sự kiện có giải thưởng giá trị lớn.** Có thể chạy thử trên máy cá nhân với dữ liệu giả. Khi dùng mạng LAN, cần giới hạn các máy được phép truy cập.

### Phạm vi và giới hạn

- Đã đọc mã nguồn ASP.NET Core, cấu hình khởi động, script PostgreSQL, luồng đăng nhập, phân quyền, API, tải tệp, quay thưởng và xuất kết quả.
- Đã kiểm tra runtime trên máy làm việc và các gói NuGet trực tiếp, gián tiếp.
- Chưa kiểm thử xâm nhập, truy vấn cơ sở dữ liệu thực tế hoặc xác minh máy chủ triển khai, tường lửa, proxy, chứng chỉ và quyền thực tế của tài khoản PostgreSQL.
- Điểm số là ước lượng định tính tại thời điểm rà soát. Các phát hiện về mã nguồn chưa chứng minh đã xảy ra gian lận hoặc rò rỉ dữ liệu.

## 1. Tổng quan

| Hạng mục | Điểm | Nhận xét |
|---|---:|---|
| Đăng nhập và mật khẩu | 8/10 | Có băm mật khẩu và giới hạn số lần đăng nhập sai |
| Phân quyền Admin, Operator | 8/10 | Kiểm tra quyền tại máy chủ |
| Phòng chống SQL Injection | 9/10 | Các truy vấn đã xem dùng tham số |
| Phòng chống CSRF | 9/10 | Có bộ lọc toàn cục và kiểm tra trên API quay |
| Phòng chống XSS | 8/10 | Đánh giá sơ bộ qua mã giao diện |
| Bảo mật API | 5/10 | Các API xem dữ liệu mở theo mặc định |
| Dữ liệu nhân viên | 4/10 | Có thể lộ thông tin cá nhân và ảnh |
| Phiên đăng nhập | 5/10 | Chưa thu hồi phiên cũ khi thay đổi tài khoản |
| HTTPS | 4/10 | Script có thể chuyển sang HTTP |
| Tải tệp | 7/10 | Có giới hạn dung lượng và kiểm tra định dạng |
| Công bằng khi quay | 4/10 | Có ngoại lệ tỷ lệ riêng ngay cả khi chọn cơ hội bằng nhau |
| Nhật ký và truy vết | 8/10 | Có nhật ký quay, cần lưu thông tin người trúng tại thời điểm quay |
| Chống quay trùng | 9/10 | Có giao dịch, khóa dòng và ràng buộc duy nhất |

## 2. Các vấn đề cần xử lý trước sự kiện

### 2.1. Chế độ “Như nhau” vẫn giữ tỷ lệ đặc biệt

**Mức ưu tiên khẩn cấp.** Hệ thống đọc `participant.percent` của từng người đủ điều kiện. Giao diện cho biết mọi người có cơ hội bằng nhau khi chọn “Như nhau”, nhưng thao tác tắt chia nhóm chỉ xóa các mức từ 1 đến 99.

| Giá trị | Hành vi của mã quay |
|---|---|
| 100 | Được chọn trước nhóm thông thường. Nếu số người ưu tiên vượt số suất, hệ thống chọn ngẫu nhiên trong nhóm ưu tiên |
| 0 | Bị loại khỏi danh sách có thể trúng |
| 1–99 | Những người cùng mức chia sẻ trọng số của cả nhóm |
| NULL | Vào nhóm có mức thấp nhất. Nếu tất cả đều NULL thì cơ hội ngang nhau |

Mã quay có ghi các mã nhân viên được ưu tiên chọn và bị loại vào nhật ký. **Chưa xác minh có nhân viên nào được gán tỷ lệ đặc biệt trong dữ liệu thật.**

**Khắc phục và nghiệm thu.** Khi chọn “Như nhau”, bỏ qua toàn bộ trọng số cá nhân. Nếu quy chế cho phép ngoại lệ, hiển thị rõ, yêu cầu phê duyệt và khóa cấu hình trước giờ quay. Kiểm thử với dữ liệu giả gồm cả 0, 100, NULL và mức thông thường để xác nhận mọi người đủ điều kiện đều vào cùng một nhóm.

**Căn cứ** · [Giao diện sự kiện, dòng 50–58](LuckyDraw/LuckyDraw.Web/Areas/Admin/Views/Events/Form.cshtml#L50-L58) · [Xử lý tỷ lệ, dòng 170–218](LuckyDraw/LuckyDraw.Web/Data/Repositories/ParticipantRepository.cs#L170-L218) · [Lưu cấu hình, dòng 155–175](LuckyDraw/LuckyDraw.Web/Areas/Admin/Controllers/EventsController.cs#L155-L175) · [Chọn người trúng và ghi nhật ký, dòng 108–154](LuckyDraw/LuckyDraw.Web/Services/DrawService.cs#L108-L154)

### 2.2. Khách chưa đăng nhập có thể xem thông tin nhân viên

**Mức ưu tiên khẩn cấp.** Giá trị mặc định của `LuckyDraw:PublicView` là `true`. Khi có sự kiện đang chiếu, người truy cập được máy chủ có thể xem mã nhân viên, họ tên, phòng ban, chức vụ, đường dẫn ảnh, trạng thái vắng mặt và kết quả trúng thưởng qua API xem.

**Khắc phục trước mắt.** Đặt biến môi trường `LuckyDraw__PublicView=false` hoặc bổ sung mục sau vào cấu hình hiện có.

```json
{
  "LuckyDraw": {
    "PublicView": false
  }
}
```

Bổ sung quyền chỉ xem cho máy chiếu, tách quyền xem danh sách nhân viên khỏi quyền xem thông tin sân khấu và chỉ trả các trường cần thiết. Việc tắt chế độ xem công khai chưa bảo vệ các tệp ảnh tĩnh ở mục 3.1.

**Nghiệm thu.** Khách chưa đăng nhập không đọc được danh sách và kết quả. Tài khoản máy chiếu không thể quay, đánh dấu vắng hoặc xuất dữ liệu ngoài quyền được cấp.

**Căn cứ** · [ViewApiController, dòng 37–130](LuckyDraw/LuckyDraw.Web/Controllers/Api/ViewApiController.cs#L37-L130) · [HomeController, dòng 19–25](LuckyDraw/LuckyDraw.Web/Controllers/HomeController.cs#L19-L25)

### 2.3. Script khởi động cho phép HTTP trên mạng LAN

**Mức ưu tiên khẩn cấp.** Khi thiếu chứng chỉ hoặc mật khẩu chứng chỉ, hai script khởi động có thể chạy HTTP trên mọi giao diện mạng. Cookie đăng nhập dùng `SameAsRequest`. Nếu đăng nhập qua HTTP, mật khẩu và cookie phiên có thể bị lộ trên đường truyền. Tại thời điểm rà soát, thư mục dự án trên máy làm việc chưa có `certs/luckydraw.pfx`.

**Khắc phục và nghiệm thu.** Bắt buộc HTTPS khi vận hành, dừng khởi động nếu thiếu cấu hình TLS cần thiết và đặt cookie xác thực cùng cookie chống CSRF thành `SecurePolicy.Always`. Kiểm tra máy khách tin cậy chứng chỉ, HTTP không nhận thông tin đăng nhập và cookie có cờ `Secure`. Nếu dùng proxy kết thúc TLS, xác minh cấu hình giao thức chuyển tiếp.

**Căn cứ** · [Program.cs, dòng 51–108](LuckyDraw/LuckyDraw.Web/Program.cs#L51-L108) · [Chạy bản dựng sẵn, dòng 36–59](LuckyDraw/chay-ban-build-san.bat#L36-L59) · [Chạy ngầm, dòng 27–41](LuckyDraw/chay-ngam.bat#L27-L41) · [Hướng dẫn TLS của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html)

### 2.4. Khóa tài khoản hoặc đổi quyền chưa thu hồi phiên cũ

**Mức ưu tiên khẩn cấp.** Cookie xác thực chứa quyền tại thời điểm đăng nhập, có thời hạn 12 giờ và tự gia hạn khi sử dụng. Chưa thấy cơ chế kiểm tra lại trạng thái tài khoản khi xác thực cookie. Phiên cũ có thể tiếp tục giữ quyền sau khi tài khoản bị khóa, xóa, hạ quyền hoặc đổi mật khẩu.

**Khắc phục và nghiệm thu.** Dùng `OnValidatePrincipal` kiểm tra trạng thái và phiên bản bảo mật của tài khoản. Vô hiệu hóa phiên cũ khi quyền, mật khẩu hoặc trạng thái thay đổi. Kiểm tra bằng hai trình duyệt và xác nhận yêu cầu có đặc quyền tiếp theo từ phiên cũ bị từ chối.

**Căn cứ** · [Cấu hình cookie, dòng 51–67](LuckyDraw/LuckyDraw.Web/Program.cs#L51-L67) · [Cấp quyền khi đăng nhập, dòng 86–94](LuckyDraw/LuckyDraw.Web/Controllers/AccountController.cs#L86-L94) · [Quản lý tài khoản, dòng 75–155](LuckyDraw/LuckyDraw.Web/Areas/Admin/Controllers/UsersController.cs#L75-L155) · [Microsoft về kiểm tra cookie](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/cookie?view=aspnetcore-8.0)

### 2.5. Thông tin hiển thị của người trúng có thể thay đổi sau khi quay

**Mức ưu tiên khẩn cấp.** Bảng `draw_result` lưu mã tham chiếu người tham dự và giải. Khi xem kết quả hoặc xuất Excel, ứng dụng lấy thông tin hiện tại từ bảng người tham dự và giải thưởng. Nếu Admin sửa mã nhân viên hoặc họ tên, bản xuất sau đó có thể khác bản công bố dù mã tham chiếu của kết quả vẫn giữ nguyên.

**Khắc phục và nghiệm thu.** Lưu mã nhân viên, họ tên, phòng ban và thông tin giải ngay trong giao dịch ghi kết quả. Hạn chế sửa thông tin định danh sau khi trúng. Ghi lại lý do, người thực hiện, giá trị trước và sau đối với điều chỉnh hợp lệ. Kiểm tra rằng sửa hồ sơ hoặc nhập lại danh sách không làm thay đổi bản kết quả gốc.

**Căn cứ** · [Cấu trúc kết quả, dòng 128–151](LuckyDraw/database/01_schema.sql#L128-L151) · [Truy vấn kết quả, dòng 27–42](LuckyDraw/LuckyDraw.Web/Data/Repositories/ResultRepository.cs#L27-L42) · [Cập nhật hồ sơ, dòng 158–168](LuckyDraw/LuckyDraw.Web/Data/Repositories/ParticipantRepository.cs#L158-L168) · [Xuất Excel, dòng 34–37](LuckyDraw/LuckyDraw.Web/Services/ResultExporter.cs#L34-L37)

## 3. Các vấn đề ưu tiên cao

### 3.1. Ảnh nhân viên nằm trong thư mục công khai

Ứng dụng lưu ảnh trong `wwwroot/uploads/` và `wwwroot/images/photos/`. Phần phục vụ tệp tĩnh chạy trước xác thực và phân quyền. Người biết đường dẫn có thể đọc ảnh ngay cả khi đã tắt `PublicView`.

Chuyển ảnh ra ngoài `wwwroot`, phục vụ qua chức năng kiểm tra quyền và loại bỏ bản công khai sau khi chuyển. Xác nhận khách không đọc được ảnh qua cả đường dẫn cũ và mới.

**Căn cứ** · [Program.cs, dòng 143–162](LuckyDraw/LuckyDraw.Web/Program.cs#L143-L162) · [FileStorage, dòng 44–52](LuckyDraw/LuckyDraw.Web/Services/FileStorage.cs#L44-L52) · [ImagesController, dòng 19–42](LuckyDraw/LuckyDraw.Web/Areas/Admin/Controllers/ImagesController.cs#L19-L42) · [Microsoft về bảo vệ tệp tĩnh](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/static-files?view=aspnetcore-8.0)

### 3.2. .NET 8 đã hết hỗ trợ

[Dự án web](LuckyDraw/LuckyDraw.Web/LuckyDraw.Web.csproj) dùng `net8.0`. Máy làm việc có ASP.NET Core Runtime 8.0.24. Theo [chính sách hỗ trợ của Microsoft](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core), .NET 8 hết hỗ trợ ngày 10/11/2026. Nên nâng cấp lên .NET 10 LTS, đồng bộ [Dockerfile](LuckyDraw/LuckyDraw.Web/Dockerfile), script khởi động và runtime trên máy chủ. Chạy lại kiểm thử đăng nhập, quay, khôi phục kết quả và xuất Excel sau nâng cấp.

Lệnh kiểm tra phụ thuộc đã chạy từ thư mục cha của kho mã nguồn. Có thể chạy lại từ thư mục gốc Git bằng lệnh sau.

```powershell
dotnet list LuckyDraw/LuckyDraw.Web/LuckyDraw.Web.csproj package --vulnerable --include-transitive --source https://api.nuget.org/v3/index.json
```

Tại thời điểm đánh giá, nguồn NuGet không báo gói có lỗ hổng đã biết trong các phụ thuộc được kiểm tra. Phạm vi này không bao gồm runtime và toàn bộ thư viện JavaScript.

### 3.3. Script SQL chưa đồng bộ với mã quay

[DrawRepository.cs, dòng 50–64](LuckyDraw/LuckyDraw.Web/Data/Repositories/DrawRepository.cs#L50-L64) đọc `participant.percent`. Các script SQL 01–07 trong kho chưa định nghĩa cột này. [01_schema.sql](LuckyDraw/database/01_schema.sql#L104-L121) tạo bảng người tham dự và [06_draw_weight.sql](LuckyDraw/database/06_draw_weight.sql) bổ sung `event.draw_json`.

Cần thống nhất cách lưu tỷ lệ, bổ sung script cập nhật và ràng buộc phù hợp với quy chế. Kiểm tra cả cài mới và nâng cấp từ bản sao dữ liệu thử nghiệm. Xác nhận có thể nhập danh sách, cấu hình tỷ lệ và hoàn thành một lượt quay sau khi phục hồi.

## 4. Các biện pháp đang có

- **Xác thực.** Dùng `PasswordHasher`, cookie `HttpOnly`, giới hạn đăng nhập sai theo tài khoản và IP. Bộ đếm hiện lưu trong bộ nhớ và mất khi ứng dụng khởi động lại. Xem [LoginThrottle.cs](LuckyDraw/LuckyDraw.Web/Services/LoginThrottle.cs).
- **Phân quyền.** Khu vực quản trị dành cho Admin. API quay và đánh dấu vắng yêu cầu Admin hoặc Operator. Có bộ lọc CSRF toàn cục. Xem [AdminControllerBase.cs](LuckyDraw/LuckyDraw.Web/Areas/Admin/Controllers/AdminControllerBase.cs#L9-L12) và [DrawApiController.cs](LuckyDraw/LuckyDraw.Web/Controllers/Api/DrawApiController.cs#L10-L29).
- **Dữ liệu và tệp.** Dùng truy vấn tham số hóa trong các luồng đã xem. Có kiểm tra kích thước, phần mở rộng và chữ ký tệp tải lên. Mật khẩu Admin ban đầu lấy từ cấu hình bên ngoài mã nguồn.
- **Quay thưởng.** Máy chủ chọn người trúng bằng `RandomNumberGenerator`, dùng giao dịch và khóa dòng giải. Chỉ mục duy nhất ngăn một người có hai kết quả còn hiệu lực trong cùng sự kiện. Xem [DrawService.cs](LuckyDraw/LuckyDraw.Web/Services/DrawService.cs) và [01_schema.sql](LuckyDraw/database/01_schema.sql#L150-L153).
- **Truy vết.** Kết quả và nhật ký lượt quay được ghi trong cùng giao dịch. [03_app_role.sql](LuckyDraw/database/03_app_role.sql) chỉ cấp quyền đọc và thêm nhật ký cho vai trò ứng dụng. Cần đối chiếu với quyền trên máy chủ thực tế.

## 5. Danh sách theo dõi khắc phục

| Hoàn tất | Ưu tiên | Công việc |
|---|---|---|
| ☐ | Khẩn cấp | Xử lý tỷ lệ 0 và 100 trong chế độ “Như nhau”, kiểm soát ngoại lệ |
| ☐ | Khẩn cấp | Giới hạn API dữ liệu nhân viên và tách quyền máy chiếu |
| ☐ | Khẩn cấp | Bắt buộc HTTPS và kiểm tra cookie bảo mật |
| ☐ | Khẩn cấp | Thu hồi phiên cũ sau thay đổi tài khoản |
| ☐ | Khẩn cấp | Lưu thông tin gốc của người trúng và giải tại thời điểm quay |
| ☐ | Cao | Chuyển ảnh nhân viên khỏi thư mục công khai |
| ☐ | Cao | Nâng cấp .NET 10 LTS và kiểm thử lại |
| ☐ | Cao | Đồng bộ script SQL và thử khôi phục dữ liệu |
| ☐ | Trung bình | Giới hạn tần suất API và kết nối SignalR |
| ☐ | Trung bình | Rà soát các tiêu đề bảo mật HTTP |
| ☐ | Trung bình | Bổ sung xác thực hai lớp cho Admin |
| ☐ | Trung bình | Tự động hóa kiểm thử phân quyền, thu hồi phiên và tính toàn vẹn kết quả |

Tài liệu ghi nhận hiện trạng và đề xuất khắc phục. Các ô chỉ nên được đánh dấu sau khi đã kiểm tra kết quả thực tế.

## 6. Ghi chú rà soát lại ngày 17/12/2026

Đã đối chiếu các phát hiện ở trên với mã nguồn phiên bản `89254e2`. Các phát hiện về mã nguồn đều đúng. **Quyết định hiện tại là chỉ ghi nhận, chưa sửa mã nguồn.** Các ô ở mục 5 vì vậy vẫn để trống.

### 6.1. Mức ưu tiên sau khi rà soát

| Mục | Mức trong tài liệu | Mức sau rà soát | Ghi chú |
|---|---|---|---|
| 2.2. Xem dữ liệu nhân viên không cần đăng nhập | Khẩn cấp | Khẩn cấp | Có thể xử lý bằng cách đặt `PublicView` thành `false`. Khi đó máy chiếu phải đăng nhập trước |
| 2.3. HTTPS | Khẩn cấp | Khẩn cấp | Phải cấu hình trên IIS trước, xem mục 6.2 |
| 3.1. Ảnh nhân viên công khai | Cao | Cao | Có thể kiểm tra đăng nhập trước khi trả ảnh, không bắt buộc chuyển thư mục |
| 3.3. Script SQL thiếu cột `percent` | Cao | Cao | Cài mới từ script 01–07 thì quay thưởng báo lỗi. Cơ sở dữ liệu đã có cột này không bị ảnh hưởng |
| 2.5. Kết quả thay đổi theo hồ sơ | Khẩn cấp | Trung bình | Chỉ Admin sửa được hồ sơ và nhật ký đã lưu mã nhân viên trúng lúc quay. Nhật ký sửa hồ sơ chưa lưu giá trị trước khi sửa |
| Tiêu đề bảo mật HTTP | Trung bình | Thấp | Trang đăng nhập đã có `X-Frame-Options`. Mã nguồn chưa đặt tiêu đề bảo mật nào khác cho toàn ứng dụng |

### 6.2. HTTPS trên máy chủ

- Trang đăng nhập tại `http://10.7.1.39:8090` đang chạy HTTP và không chuyển sang HTTPS.
- Máy chủ này trả lời qua IIS, nên sửa hai script `.bat` ở mục 2.3 không có tác dụng tại đây. Cần gắn chứng chỉ và mở cổng HTTPS trên IIS.
- Chỉ đặt cookie thành `SecurePolicy.Always` sau khi HTTPS đã hoạt động. Đặt sớm hơn sẽ làm người dùng không đăng nhập được.

### 6.3. Chưa cần thực hiện

| Công việc | Lý do |
|---|---|
| Tách quyền riêng cho máy chiếu | Máy chiếu dùng để quay vốn phải đăng nhập. Chỉ cần khi có thêm màn hình chỉ để xem |
| Giới hạn tần suất API và kết nối SignalR | Ít lợi ích khi chỉ dùng trong mạng LAN. Cần xem lại nếu mở ra Internet |
| Xác thực hai lớp cho Admin | Ít lợi ích khi chỉ dùng trong mạng LAN. Cần xem lại nếu mở ra Internet |
| Tự động hóa kiểm thử | Nên có, có thể làm sau sự kiện |

### 6.4. Không xử lý trong đợt này

Ba mục sau được chủ động đưa ra ngoài phạm vi. Rủi ro vẫn còn.

| Mục | Rủi ro còn lại |
|---|---|
| 2.1. Kiểm soát tỷ lệ đặc biệt 100% và 0% | Chế độ “Như nhau” chưa bảo đảm cơ hội bằng nhau nếu có người được gán một trong hai mức này |
| 2.4. Thu hồi phiên khi khóa hoặc đổi quyền tài khoản | Tài khoản bị khóa hoặc hạ quyền vẫn có thể dùng phiên đăng nhập cũ |
| 3.2. Nâng cấp .NET 10 LTS | .NET 8 đã hết hỗ trợ, không còn nhận bản vá bảo mật |

### 6.5. Phát hiện bổ sung

- **Ảnh nhân viên có thể bị đưa nhầm lên Git.** Thư mục `LuckyDraw/LuckyDraw.Web/wwwroot/images/photos/` chưa có trong `.gitignore`. Tại thời điểm rà soát, kho mã nguồn và lịch sử Git chưa có ảnh nào trong thư mục này.
- **Máy chủ mất kết nối cơ sở dữ liệu.** Lúc 14:50 ngày 17/12/2026, trang chủ trả lỗi 500 và `/api/health` trả `db: false` trong cả ba lần thử. Chưa xác định nguyên nhân.
