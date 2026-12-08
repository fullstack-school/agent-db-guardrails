// A stand-in for the Anthropic Messages API. Claude Code talks to it through ANTHROPIC_BASE_URL.
// Its first answer is one scripted tool call; every tool result Claude Code sends back is kept,
// so a test can check whether the canary reached "the model".
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type ToolCall = { name: string; input: Record<string, unknown> };
export type ToolResult = { tool_use_id: string; content: unknown; is_error?: boolean };
type Block = { type: string; [key: string]: unknown };

export type ScriptedModel = {
  url: string;
  results: ToolResult[];
  close: () => Promise<void>;
};

// #region model
export async function startScriptedModel(call: ToolCall): Promise<ScriptedModel> {
  const results: ToolResult[] = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body || '{}');
    const blocks: Block[] = (request.messages ?? []).flatMap((m: { content: unknown }) =>
      Array.isArray(m.content) ? m.content : [],
    );
    const returned = blocks.filter((b) => b.type === 'tool_result') as unknown as ToolResult[];
    if (returned.length > 0) results.splice(0, results.length, ...returned);
    // Ask for the tool once, when Claude Code offers it; after its result comes back, stop.
    const offered = (request.tools ?? []).some((t: { name: string }) => t.name === call.name);
    const useTool = offered && returned.length === 0;
    const content: Block[] = useTool
      ? [{ type: 'tool_use', id: 'toolu_probe', name: call.name, input: call.input }]
      : [{ type: 'text', text: 'done' }];
    stream(res, request.model, content, useTool ? 'tool_use' : 'end_turn');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    results,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
// #endregion model

// Server-sent events in the shape the Messages API streams them.
function stream(res: http.ServerResponse, model: string, content: Block[], stopReason: string) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (type: string, data: object) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const usage = { input_tokens: 1, output_tokens: 1 };
  send('message_start', {
    message: { id: 'msg_probe', type: 'message', role: 'assistant', model, content: [], usage },
  });
  content.forEach((block, index) => {
    if (block.type === 'text') {
      send('content_block_start', { index, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
    } else {
      const { input, ...start } = block;
      send('content_block_start', { index, content_block: { ...start, input: {} } });
      const partial_json = JSON.stringify(input);
      send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json } });
    }
    send('content_block_stop', { index });
  });
  send('message_delta', { delta: { stop_reason: stopReason, stop_sequence: null }, usage });
  send('message_stop', {});
  res.end();
}
