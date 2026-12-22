import { fail } from '../../../../../lib/broker/http';
import { subscribeOrders } from '../../../../../lib/broker/feed';
import { requireUser } from '../../../../../lib/broker/guards';
import { brokerById } from '../../../../../lib/broker/registry';
import { getToken } from '../../../../../lib/broker/session-store';
import { BrokerError } from '../../../../../lib/broker/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Server-sent events: `order` whenever the broker pushes an order update (the panel then re-reads the order book at
 * once instead of waiting for its next poll), `feed` when the broker socket goes live or down.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireUser();
    const broker = brokerById((await params).id);
    const token = getToken(broker.id);
    if (!token) throw new BrokerError('Not connected', 401);
    const enc = new TextEncoder();
    let stop = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (event: string, data: unknown) => {
          try {
            controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            stop();
          }
        };
        const unsubscribe = subscribeOrders(broker, token, {
          update: () => send('order', { at: Date.now() }),
          state: (state, why) => send('feed', { state, why }),
        });
        // A ping every 15 s keeps proxies and the browser from timing an idle stream out.
        const ping = setInterval(() => send('ping', 0), 15_000);
        let stopped = false;
        stop = () => {
          if (stopped) return;
          stopped = true;
          clearInterval(ping);
          unsubscribe();
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        };
        req.signal.addEventListener('abort', () => stop());
      },
      cancel() {
        stop();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
