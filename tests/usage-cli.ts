import { runCli } from '../scripts/collect';

globalThis.fetch = async () => { process.stdout.write('called'); throw new Error('unexpected'); };
await runCli(process.argv[2]);
