# Tìm người Điếc

App giúp hội thánh ngôn ngữ ký hiệu tìm, lưu và thăm lại người Điếc theo khu vực.
Chạy trên iPhone, iPad, Android và máy tính, trong trình duyệt. Miễn phí. Giao diện có tiếng Việt, English, 한국어 và 日本語.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/vangquan/tim-nguoi-diec)

## Mỗi hội thánh có một bản riêng

Dữ liệu của hội thánh nằm trên tài khoản Cloudflare của chính hội thánh.
Không hội thánh nào thấy dữ liệu của hội thánh khác, và người làm ra app cũng không thấy.

## Cài đặt (khoảng 15 phút)

1. **Tạo tài khoản Cloudflare miễn phí** tại [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
   Nên dùng email riêng của hội thánh, không dùng email cá nhân, để dễ bàn giao.
2. **Tạo tài khoản GitHub miễn phí** tại [github.com/signup](https://github.com/signup), cũng bằng email đó.
3. **Bấm nút "Deploy to Cloudflare"** ở trên.
   - Đăng nhập Cloudflare, rồi nối với GitHub khi được hỏi.
   - Ở ô **SETUP_CODE**, tự đặt một mã cài đặt, ví dụ 6 chữ số. Nhớ mã này.
   - Giữ nguyên các ô khác, bấm **Create and deploy**.
4. Khi xong, Cloudflare cho một địa chỉ dạng `https://tim-nguoi-diec.<tên>.workers.dev`. **Mở địa chỉ đó.**
5. Nhập tên hội thánh, tên của anh, và mã cài đặt. Anh trở thành trưởng lão quản lý app.
   Nếu app báo chưa có mã hoặc mã không đúng: vào Cloudflare → **Workers & Pages** → **tim-nguoi-diec** → **Settings** → **Runtime variables and secrets** → **+ Add variable** → Type **Secret**, tên `SETUP_CODE`, nhập mã → **Deploy**.
6. **Vẽ ranh giới hội thánh**: chọn các xã, phường theo tên, hoặc vẽ bằng tay trên bản đồ.
   Bấm **Tự chia theo đường phố**. Nơi đông nhà có khu vực nhỏ, nơi thưa nhà có khu vực lớn.
   Nên làm bước này trên iPad hoặc máy tính.
7. **Kết nối Telegram** (xem phần dưới).
8. **Mời người dùng**: Quản lý → Mời người dùng mới → chọn vai trò → gửi link qua Telegram.
   Mỗi link dùng được một lần, cho một người, trong 7 ngày.

Muốn trình diễn trước khi dùng thật: Quản lý → **Tạo người mẫu**. Khi bắt đầu dùng thật, bấm **Xóa người mẫu**.

## Kết nối Telegram

Mỗi hội thánh có bot riêng. Sau bước này mọi người chỉ cần mở Telegram, không cần biết trang web.

1. Trong Telegram, mở **@BotFather**, gửi `/newbot`. Đặt tên cho bot, rồi đặt tên người dùng kết thúc bằng `bot`.
2. BotFather gửi lại một **mã bot** (token). Mã này như mật khẩu: không gửi cho ai, không đăng ở đâu.
3. Trên Cloudflare: **Workers & Pages** → **tim-nguoi-diec** → **Settings** → **Runtime variables and secrets** → **+ Add variable** → Type **Secret**, tên `BOT_TOKEN`, dán mã bot → **Deploy**.
4. Mở lại trang web của app một lần. App tự nối với bot và tự đặt nút **Mở app** trong khung chat.
5. Bấm **Dùng trong Telegram** → **Mở Telegram** → **Start**.

Để vào app nhanh hơn: trong @BotFather, gửi `/mybots` → chọn bot → **Bot Settings** → **Configure Mini App** → **Enable Mini App**, rồi gửi địa chỉ web của app. Sau đó mỗi người mở app một lần và bấm **Thêm vào màn hình chính**.

Bot chỉ nhắn mã khu vực và tên người giữ khu vực. Bot không gửi tên, địa chỉ hay hình của người Điếc.

## Thêm vào màn hình chính

- iPhone, iPad: mở bằng Safari → nút Chia sẻ → **Thêm vào MH chính**.
- Android: mở bằng Chrome → menu ⋮ → **Thêm vào màn hình chính**.

## Cập nhật

Khi có bản mới, người quản lý thấy **Có bản mới** ở màn hình chính. Hội thánh tự chọn lúc cập nhật. Dữ liệu và cài đặt giữ nguyên.

- **Không cần cài gì thêm:** Cloudflare → **Workers & Pages** → chọn app → **Deployments** → lần build trên cùng → **Retry build**.
- **Cập nhật bằng một nút trong app** (cài một lần): **Settings** → **Builds** → **Deploy Hooks** → đặt tên, chọn nhánh `main` → **Create** → chép địa chỉ. Rồi vào **Runtime variables and secrets** → **+ Add variable** → Type **Secret**, tên `UPDATE_HOOK`, dán địa chỉ → **Deploy**. Địa chỉ này như mật khẩu.

Bản mới lấy từ nhánh `stable` của kho gốc. Muốn giữ nguyên bản đang dùng, đặt build variable `NO_UPDATE` = `1`.

## Vai trò

| Vai trò | Xem | Thêm, sửa người | Khu vực |
|---|---|---|---|
| Công bố | Tùy cài đặt | Có | Nhận, trả, báo xong |
| Giám thị nhóm | Tùy cài đặt | Có | Nhận, trả, báo xong |
| Tôi tớ khu vực | Tất cả | Có | Chia, sửa, gộp, giao |
| Giám thị công tác | Tất cả | Có | Tất cả |
| Trưởng lão | Tất cả | Có | Xác nhận "Không có người ở" |
| Giám thị vòng quanh | Tất cả | Không | Nhận khu vực |
| Giám thị vòng quanh thay thế | Tất cả, chỉ đến ngày hết quyền | Không | Nhận khu vực |

**Tùy cài đặt:** ban đầu, công bố và giám thị nhóm chỉ thấy người Điếc trong khu vực mình đang giữ và người do chính mình lưu. Hội đồng trưởng lão có thể cho thấy tất cả: Quản lý → Công bố thấy những ai.

Quyền **quản lý** (người dùng, thùng rác, xóa theo yêu cầu, tạm khóa) do hội đồng trưởng lão giao, khi tạo link mời.

## Riêng tư

- Chỉ người có link mời mới vào được.
- Người bị gỡ mất quyền ngay.
- **Tạm khóa** chặn mọi người trừ trưởng lão.
- Khi một người Điếc xin không lưu thông tin, trưởng lão **xóa vĩnh viễn**; app chỉ ghi ngày xóa và người xóa.
- **Tải bản sao lưu** để giữ một bản dữ liệu.
- Có dùng app hay không là do hội đồng trưởng lão mỗi hội thánh quyết định.

## Phần mềm dùng trong app

Bản đồ nền và dữ liệu đường phố từ [OpenFreeMap](https://openfreemap.org); tìm phường, xã bằng [Nominatim](https://nominatim.org). Dữ liệu © [OpenStreetMap](https://www.openstreetmap.org/copyright).
Thư viện [MapLibre GL JS](https://maplibre.org) (BSD-3), [Turf](https://turfjs.org) (MIT), [@twa-dev/sdk](https://github.com/twa-dev/SDK) (MIT), [vector-tile-js](https://github.com/mapbox/vector-tile-js) và [pbf](https://github.com/mapbox/pbf) (BSD-3), biểu tượng [Lucide](https://lucide.dev) (ISC).
