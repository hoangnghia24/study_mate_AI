/**
 * Hàng đợi chung cho mọi việc dùng AI: mỗi lúc chỉ MỘT việc trọn vẹn được chạy (cả một quiz, cả một tài liệu...),
 * việc khác chờ tới lượt theo thứ tự gửi. Nhờ vậy Ollama không bị dồn việc, và hạn giờ của mỗi lần gọi AI
 * chỉ tính từ lúc AI thật sự bắt đầu làm.
 *
 * Hàng đợi không bị kẹt: lần gọi AI nào cũng có hạn giờ, việc đứng yên quá lâu bị dừng, và người dùng hủy được
 * việc đang chờ hoặc đang chạy.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { ApiError } from "../utils/http.js";

/** Số việc đang chạy và đang chờ tối đa của mỗi người, để một người không chiếm hết hàng đợi. */
export const MAX_TURNS_PER_USER = 20;
/** Việc đang giữ lượt mà không gọi AI lần nào trong chừng này thời gian thì coi là bị treo (dài hơn hạn của một lần gọi AI). */
const STALL_MS = 10 * 60_000;

/** Việc đã bị người dùng hủy. */
export class AiCancelled extends ApiError {
  constructor() {
    super(409, "AI_CANCELLED", "Việc này đã được hủy.");
  }
}

type Turn = {
  id: string;
  ownerId: string;
  first: boolean;
  controller: AbortController;
  start: () => void;
  /** Báo việc vẫn đang tiến triển, để không bị coi là treo. */
  touch: () => void;
};

const context = new AsyncLocalStorage<Turn>();
const waiting: Turn[] = [];
let current: Turn | null = null;

function next() {
  if (current) return;
  current = waiting.shift() ?? null;
  current?.start();
}

/** Báo lỗi 429 nếu người này đã có quá nhiều việc. Gọi trước khi tạo job. */
export function assertQueueRoom(ownerId: string) {
  const mine = waiting.filter((t) => t.ownerId === ownerId).length + (current?.ownerId === ownerId ? 1 : 0);
  if (mine >= MAX_TURNS_PER_USER) {
    throw new ApiError(429, "AI_QUEUE_FULL", `Bạn đang có ${mine} việc chờ AI. Hãy đợi bớt việc xong rồi thêm tiếp.`);
  }
}

type TurnOptions = {
  ownerId: string;
  /** Dùng để hỏi vị trí chờ và hủy (thường là id của job). */
  id?: string;
  /** Xếp lên đầu hàng chờ (không ngắt việc đang chạy). Chỉ dùng cho chấm bài: ngắn và người học đang đợi điểm. */
  first?: boolean;
  /** Chờ quá chừng này mà chưa tới lượt thì thôi, báo lỗi `error()`. */
  maxWait?: { ms: number; error: () => Error };
};

/** Chờ tới lượt rồi chạy `run`. Đang ở trong một lượt thì chạy luôn, không xếp hàng lần nữa. */
export function inAiTurn<T>(options: TurnOptions, run: () => Promise<T>): Promise<T> {
  if (context.getStore()) return run();
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController();
    let expiry: NodeJS.Timeout | undefined;
    let stall: NodeJS.Timeout | undefined;

    const turn: Turn = {
      id: options.id ?? randomUUID(),
      ownerId: options.ownerId,
      first: options.first ?? false,
      controller,
      touch() {
        clearTimeout(stall);
        if (current !== turn) return;
        stall = setTimeout(() => controller.abort(new ApiError(504, "AI_STALLED", "Việc này đứng quá lâu nên đã được dừng để nhường lượt cho việc khác. Hãy thử lại.")), STALL_MS);
        stall.unref();
      },
      start() {
        clearTimeout(expiry);
        turn.touch();
        context.run(turn, async () => run()).then(
          (value) => finish(() => resolve(value)),
          (error) => finish(() => reject(error)),
        );
      },
    };

    /** Trả lượt ngay cả khi `run` không bao giờ kết thúc; phần còn chạy sót không gọi AI được nữa (xem aiSignal). */
    function finish(settle: () => void) {
      clearTimeout(expiry);
      clearTimeout(stall);
      settle();
      const index = waiting.indexOf(turn);
      if (index >= 0) waiting.splice(index, 1);
      if (current === turn) {
        current = null;
        next();
      }
    }

    controller.signal.addEventListener("abort", () => finish(() => reject(controller.signal.reason)), { once: true });
    if (options.maxWait) {
      const { ms, error } = options.maxWait;
      expiry = setTimeout(() => controller.abort(error()), ms);
    }
    const firsts = waiting.filter((t) => t.first).length;
    waiting.splice(turn.first ? firsts : waiting.length, 0, turn);
    next();
  });
}

/** Số việc AI đang chạy và đang chờ của mọi người. Bộ tự cập nhật đợi về 0 mới khởi động lại backend. */
export const queueSize = () => waiting.length + (current ? 1 : 0);

/** Số việc phải xong trước khi tới lượt việc này; 0 nếu đang chạy hoặc không có trong hàng đợi. */
export function turnsAhead(id: string) {
  return waiting.findIndex((t) => t.id === id) + 1;
}

/** Hủy việc đang chờ hoặc đang chạy. Lần gọi Ollama dở dang bị ngắt ngay. */
export function cancelTurn(id: string) {
  const turn = current?.id === id ? current : waiting.find((t) => t.id === id);
  turn?.controller.abort(new AiCancelled());
}

/** Gọi trước khi lưu kết quả: việc đã bị hủy thì dừng ở đây, không lưu nữa. */
export function assertTurnActive() {
  context.getStore()?.controller.signal.throwIfAborted();
}

/** Tín hiệu dừng của lượt hiện tại, để ngắt lần gọi Ollama khi việc bị hủy. */
export function aiSignal() {
  const turn = context.getStore();
  turn?.touch();
  return turn?.controller.signal;
}

/** Đang ở trong một lượt AI. */
export const hasTurn = () => context.getStore() !== undefined;

/** Thêm vị trí chờ vào thông tin job trả cho frontend. */
export function withQueue<T extends { id: string; message: string }>(job: T): T & { ahead: number } {
  const ahead = turnsAhead(job.id);
  return { ...job, ahead, message: ahead ? waitingText(ahead) : job.message };
}

export const waitingText = (ahead: number) => `Đang chờ tới lượt, còn ${ahead} việc AI phía trước.`;
