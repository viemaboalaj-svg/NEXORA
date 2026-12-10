
interface Env {
  AI: {
    run(
      model: string,
      inputs: {
        multipart: {
          body: ReadableStream<Uint8Array> | null;
          contentType: string;
        };
      }
    ): Promise<unknown>;
  };
}

const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

const ALLOWED_ORIGINS = [
  "https://viemaboalaj-svg.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
];

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin)
    ? origin
    : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
    "Vary": "Origin"
  };
}

function json(data: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(origin)
  });
}

function decodeImage(base64: string): Uint8Array {
  const clean = base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const url = new URL(request.url);

    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return json({ success: false, error: "Origin not allowed" }, 403, origin);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin)
      });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return json({
        success: true,
        service: "NEXORA Image AI",
        status: "ready"
      }, 200, origin);
    }

    if (request.method !== "POST") {
      return json({ success: false, error: "Method not allowed" }, 405, origin);
    }

    if (url.pathname !== "/generate" && url.pathname !== "/edit") {
      return json({ success: false, error: "Unknown endpoint" }, 404, origin);
    }

    try {
      const body = await request.json() as {
        prompt?: string;
        imageBase64?: string;
        mimeType?: string;
      };

      const prompt = body.prompt?.trim();

      if (!prompt) {
        return json({
          success: false,
          error: "اكتبي وصف الصورة أولاً."
        }, 400, origin);
      }

      if (prompt.length > 2000) {
        return json({
          success: false,
          error: "الوصف طويل جداً."
        }, 400, origin);
      }

      const form = new FormData();

      form.append("prompt", prompt);
      form.append("width", "1024");
      form.append("height", "1024");

      if (url.pathname === "/edit") {
        if (!body.imageBase64) {
          return json({
            success: false,
            error: "ارفعي صورة لتعديلها أولاً."
          }, 400, origin);
        }

        if (body.imageBase64.length > 5_500_000) {
          return json({
            success: false,
            error: "حجم الصورة كبير. اختاري صورة أصغر."
          }, 413, origin);
        }

        const mimeType = body.mimeType || "image/png";

        if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) {
          return json({
            success: false,
            error: "صيغة الصورة غير مدعومة."
          }, 400, origin);
        }

        const bytes = decodeImage(body.imageBase64);

        const buffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buffer).set(bytes);

        const imageBlob = new Blob([buffer], { type: mimeType });

        form.append("input_image_0", imageBlob, "input-image.png");
      }

      const serialized = new Response(form);
      const contentType = serialized.headers.get("content-type");

      if (!serialized.body || !contentType) {
        throw new Error("Could not prepare image request.");
      }

      const result = await env.AI.run(MODEL, {
        multipart: {
          body: serialized.body,
          contentType
        }
      }) as { image?: string };

      if (!result.image) {
        throw new Error("The AI model did not return an image.");
      }

      return json({
        success: true,
        image: `data:image/png;base64,${result.image}`
      }, 200, origin);

    } catch (error) {
      console.error("NEXORA Image AI error:", error);

      return json({
        success: false,
        error: "تعذر إنشاء الصورة أو تعديلها. حاولي مرة أخرى."
      }, 500, origin);
    }
  }
};
