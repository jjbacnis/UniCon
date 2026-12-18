/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Drives owned synthetic Chromium tabs without Playwright's automatic focus emulation.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { chromium } from '@playwright/test';
import { z } from 'zod';

// A second CDP session cannot release the first session's visibility capture handle.
// Chromium implementation: https://chromium.googlesource.com/chromium/src/+/main/content/browser/devtools/protocol/emulation_handler.cc
export async function nativeChromium() {
  const directory = await mkdtemp(join(tmpdir(), 'unicon-focus-'));
  const process = spawn(
    chromium.executablePath(),
    [
      '--remote-debugging-pipe',
      `--user-data-dir=${directory}`,
      '--no-startup-window',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-extensions',
      '--disable-sync',
      '--no-sandbox',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const input = process.stdio[3],
    output = process.stdio[4];
  if (!(input instanceof Writable) || !(output instanceof Readable))
    throw new Error('NATIVE_PIPE_UNAVAILABLE');
  const commandPipe: Writable = input;
  const exited = new Promise<void>((resolve) => process.once('close', () => resolve()));
  let sequence = 0,
    buffer = '';
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  output.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    let boundary: number;
    while ((boundary = buffer.indexOf('\0')) >= 0) {
      const message = z
        .object({
          id: z.number().optional(),
          result: z.unknown().optional(),
          error: z.unknown().optional(),
        })
        .parse(JSON.parse(buffer.slice(0, boundary)));
      buffer = buffer.slice(boundary + 1);
      if (message.id === undefined) continue;
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request?.reject(new Error('NATIVE_CDP_ERROR'));
      else request?.resolve(message.result);
    }
  });
  process.on('error', () => {
    for (const request of pending.values()) request.reject(new Error('NATIVE_BROWSER_UNAVAILABLE'));
    pending.clear();
  });
  async function send(method: string, params: object = {}, sessionId?: string): Promise<unknown> {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('NATIVE_CDP_TIMEOUT'));
      }, 5000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      commandPipe.write(
        JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0',
      );
    });
  }
  return {
    send,
    async evaluate<T>(sessionId: string, expression: string, schema: z.ZodType<T>): Promise<T> {
      const response = z
        .object({
          result: z.object({ value: z.unknown() }),
          exceptionDetails: z.unknown().optional(),
        })
        .parse(
          await send(
            'Runtime.evaluate',
            { expression, awaitPromise: true, returnByValue: true },
            sessionId,
          ),
        );
      if (response.exceptionDetails) throw new Error('NATIVE_EVALUATION_FAILED');
      return schema.parse(response.result.value);
    },
    async close() {
      await send('Browser.close').catch(() => {});
      const timer = setTimeout(() => process.kill('SIGKILL'), 3000);
      await exited;
      clearTimeout(timer);
      await rm(directory, { recursive: true, force: true });
    },
  };
}
