# Ollama local

Mô hình chạy trên laptop qua Ollama, không dùng dịch vụ AI bên ngoài. Dịch vụ
được khai báo trong `../compose.yaml` và chỉ bind vào loopback máy chủ.

```sh
docker compose up -d ollama
docker compose exec ollama ollama pull qwen2.5:3b
```

Tên mô hình được chọn bằng `OLLAMA_MODEL` trong `BE/.env`. Ollama phục vụ REST
API nội bộ tại `http://127.0.0.1:11434`; chỉ backend gọi endpoint này. Không
tạo tunnel hoặc port-forward cho cổng Ollama.
