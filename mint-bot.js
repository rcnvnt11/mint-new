#!/usr/bin/env node
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import os from 'os';
import inquirer from 'inquirer';
import chalk from 'chalk';
import ora from 'ora';
import { ethers } from 'ethers';

const C = chalk;
const ENV_PATH = path.resolve(process.cwd(), '.env');
const WALLETS_PATH = path.resolve(process.cwd(), 'wallets.txt');

const state = {
  rpcUrl: process.env.RPC_URL || 'https://rpc.ankr.com/eth_sepolia',
  contract: process.env.CONTRACT_ADDRESS || '',
  mintFuncSig: process.env.MINT_FUNC_SIG || (process.env.MINT_FUNC ? `function ${process.env.MINT_FUNC}(uint256)` : 'function mint(uint256)'),
  mintAmount: Number(process.env.MINT_AMOUNT || 1),
  mintPrice: process.env.MINT_PRICE ? String(process.env.MINT_PRICE) : '0',
  gasLimit: Number(process.env.GAS_LIMIT || 300000),
  use1559: (process.env.MAX_FEE_GWEI || process.env.MAX_PRIORITY_GWEI) ? true : false,
  maxFee: process.env.MAX_FEE_GWEI ? Number(process.env.MAX_FEE_GWEI) : null,
  maxPrio: process.env.MAX_PRIORITY_GWEI ? Number(process.env.MAX_PRIORITY_GWEI) : null,
  retries: Number(process.env.RETRY_ATTEMPTS || 2),
  multiParallel: true,
  conc: 2,
  abiOverride: process.env.ABI_OVERRIDE || ''
};

function banner() {
  console.clear();
  console.log(C.greenBright('==========================='));
  console.log(C.greenBright(' NFT Mint Bot - Menu CLI'));
  console.log(C.greenBright('===========================\n'));
  console.log(C.gray('Config saat ini:'));
  console.log(`${C.gray('RPC URL            :')} ${state.rpcUrl}`);
  console.log(`${C.gray('Contract Address   :')} ${state.contract || C.red('(belum di-set)')}`);
  console.log(`${C.gray('Mint Function Sig  :')} ${state.mintFuncSig}`);
  console.log(`${C.gray('Mint Amount        :')} ${state.mintAmount}`);
  console.log(`${C.gray('Mint Price / NFT   :')} ${state.mintPrice}`);
  console.log(`${C.gray('Gas Limit          :')} ${state.gasLimit}`);
  console.log(`${C.gray('EIP-1559           :')} ${state.use1559 ? 'YA' : 'TIDAK'}`);
  console.log(`${C.gray('maxFeePerGas (gwei):')} ${state.use1559 ? (state.maxFee ?? '(auto)') : '(auto)'}`);
  console.log(`${C.gray('maxPriorityFee (gwei):')} ${state.use1559 ? (state.maxPrio ?? '(auto)') : '(auto)'}`);
  console.log(`${C.gray('Retries/Wallet     :')} ${state.retries}`);
  console.log(`${C.gray('Multi Parallel     :')} ${state.multiParallel ? `YA (conc=${state.conc})` : 'TIDAK'}`);
  console.log('');
}

async function mainMenu() {
  banner();
  const { choice } = await inquirer.prompt([
    {
      type: 'list',
      name: 'choice',
      message: C.cyan('Pilih opsi: (Use arrow keys)'),
      pageSize: 10,
      choices: [
        '1) Set Contract Address',
        '2) Set Mint Function Signature',
        '3) Set Mint Price & Amount',
        '4) Set RPC & Gas Booster',
        '5) Lihat/kelola wallets.txt',
        '6) Mint (Single Wallet - dari .env)',
        '7) Mint (Multi-Wallet - dari wallets.txt)',
        new inquirer.Separator(),
        'Simpan ke .env',
        'Keluar'
      ]
    }
  ]);

  switch (choice) {
    case '1) Set Contract Address': await setContract(); break;
    case '2) Set Mint Function Signature': await setFuncSig(); break;
    case '3) Set Mint Price & Amount': await setMintParams(); break;
    case '4) Set RPC & Gas Booster': await setRpcGas(); break;
    case '5) Lihat/kelola wallets.txt': await manageWallets(); break;
    case '6) Mint (Single Wallet - dari .env)': await mintSingle(); break;
    case '7) Mint (Multi-Wallet - dari wallets.txt)': await mintMulti(); break;
    case 'Simpan ke .env': await saveEnv(); break;
    default: process.exit(0);
  }
  await mainMenu();
}

async function setContract() {
  const { addr } = await inquirer.prompt([
    { name: 'addr', message: 'Contract Address (0x...):', default: state.contract }
  ]);
  state.contract = addr.trim();
}

async function setFuncSig() {
  console.log(C.gray('\nContoh:  ')+C.white('function mint(uint256)')+C.gray('  atau  ')+C.white('function publicMint(uint256)'));
  const { sig } = await inquirer.prompt([
    { name: 'sig', message: 'Mint Function Signature:', default: state.mintFuncSig }
  ]);
  state.mintFuncSig = sig.trim();
}

async function setMintParams() {
  const { price, amount } = await inquirer.prompt([
    { name: 'price', message: 'Mint Price per NFT (ETH/chain token):', default: state.mintPrice },
    { name: 'amount', message: 'Mint Amount:', default: String(state.mintAmount),
      validate: v => (+v>0) ? true : 'Harus > 0' }
  ]);
  state.mintPrice = String(price);
  state.mintAmount = Number(amount);
}

async function setRpcGas() {
  const a = await inquirer.prompt([
    { name: 'rpc', message: 'RPC URL:', default: state.rpcUrl },
    { type: 'confirm', name: 'use', message: 'Pakai EIP-1559 manual?', default: state.use1559 }
  ]);
  state.rpcUrl = a.rpc;
  state.use1559 = a.use;
  if (state.use1559) {
    const b = await inquirer.prompt([
      { name: 'maxFee', message: 'maxFeePerGas (gwei) (kosong=auto):', default: state.maxFee ?? '' },
      { name: 'maxPrio', message: 'maxPriorityFee (gwei) (kosong=auto):', default: state.maxPrio ?? '' },
      { name: 'gasLimit', message: 'Gas Limit:', default: String(state.gasLimit) }
    ]);
    state.maxFee = b.maxFee === '' ? null : Number(b.maxFee);
    state.maxPrio = b.maxPrio === '' ? null : Number(b.maxPrio);
    state.gasLimit = Number(b.gasLimit);
  } else {
    const { gasLimit } = await inquirer.prompt([{ name: 'gasLimit', message: 'Gas Limit:', default: String(state.gasLimit) }]);
    state.gasLimit = Number(gasLimit);
    state.maxFee = null; state.maxPrio = null;
  }
}

async function manageWallets() {
  console.log('');
  if (!fs.existsSync(WALLETS_PATH)) fs.writeFileSync(WALLETS_PATH, '', 'utf8');
  const content = fs.readFileSync(WALLETS_PATH, 'utf8');
  console.log(C.gray('wallets.txt (1 private key per baris):'));
  console.log(C.white(content || '(kosong)') + '\n');

  const { action } = await inquirer.prompt([
    { type: 'list', name: 'action', message: 'Aksi:', choices: ['Tambah baris', 'Hapus semua', 'Kembali'] }
  ]);
  if (action === 'Tambah baris') {
    const { pk } = await inquirer.prompt([{ name: 'pk', message: 'Private key (0x...):' }]);
    fs.appendFileSync(WALLETS_PATH, pk.trim() + os.EOL);
  }
  if (action === 'Hapus semua') {
    fs.writeFileSync(WALLETS_PATH, '', 'utf8');
    console.log(C.yellow('wallets.txt dikosongkan.\n'));
  }
}

function buildInterface() {
  try {
    return new ethers.utils.Interface([state.mintFuncSig]);
  } catch (e) {
    throw new Error(`Mint Function Signature tidak valid: ${state.mintFuncSig}`);
  }
}
function getOverrides() {
  const ov = { gasLimit: ethers.BigNumber.from(state.gasLimit) };
  if (state.use1559) {
    if (state.maxFee != null) ov.maxFeePerGas = ethers.utils.parseUnits(String(state.maxFee), 'gwei');
    if (state.maxPrio != null) ov.maxPriorityFeePerGas = ethers.utils.parseUnits(String(state.maxPrio), 'gwei');
  }
  return ov;
}

async function mintCore(pk, provider) {
  const spinner = ora(`Menandatangani tx...`).start();
  try {
    const wallet = new ethers.Wallet(pk, provider);
    const iface = buildInterface();
    const func = iface.fragments[0]; // first (and only) function
    const contract = new ethers.Contract(state.contract, iface, wallet);

    // value
    const priceWei = ethers.utils.parseEther(String(state.mintPrice || '0'));
    const totalValue = priceWei.mul(ethers.BigNumber.from(state.mintAmount));

    // buat argumen otomatis: jika func.inputs == 1 dan tipenya uint256 → isi amount
    const args = [];
    if (func.inputs && func.inputs.length > 0) {
      // simple heuristik: kalau ada param pertama tipe uint256 → isi amount
      if (func.inputs[0].type.startsWith('uint')) args.push(ethers.BigNumber.from(state.mintAmount));
    }

    const tx = await contract[func.name](...args, { ...getOverrides(), value: totalValue });
    spinner.text = `Broadcast: ${tx.hash}`;
    const rec = await tx.wait();
    spinner.succeed(`Mined in block ${rec.blockNumber} | ${tx.hash}`);
    return true;
  } catch (e) {
    spinner.fail(e.message.split('\n')[0]);
    return false;
  }
}

async function mintSingle() {
  const pk = (process.env.PRIVATE_KEY || '').trim();
  if (!pk) { console.log(C.red('PRIVATE_KEY kosong di .env')); return; }
  if (!state.contract) { console.log(C.red('Contract belum di-set')); return; }
  const provider = new ethers.providers.JsonRpcProvider(state.rpcUrl);
  await mintCore(pk, provider);
  console.log('');
}

async function mintMulti() {
  if (!fs.existsSync(WALLETS_PATH)) { console.log(C.red('wallets.txt tidak ada')); return; }
  if (!state.contract) { console.log(C.red('Contract belum di-set')); return; }
  const keys = fs.readFileSync(WALLETS_PATH, 'utf8').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if (keys.length === 0) { console.log(C.yellow('wallets.txt kosong')); return; }
  const provider = new ethers.providers.JsonRpcProvider(state.rpcUrl);
  console.log(C.gray(`Menjalankan ${keys.length} wallet (conc=${state.conc})...\n`));

  const chunks = [];
  for (let i=0; i<keys.length; i+=state.conc) chunks.push(keys.slice(i, i+state.conc));
  for (const batch of chunks) {
    await Promise.all(batch.map(pk => mintCore(pk, provider)));
  }
  console.log('');
}

async function saveEnv() {
  const lines = [];
  lines.push(`# === RPC & Kontrak ===`);
  lines.push(`RPC_URL=${state.rpcUrl}`);
  lines.push(`CONTRACT_ADDRESS=${state.contract}`);
  // kompatibel lama: derive MINT_FUNC dari signature jika sederhana
  const m = state.mintFuncSig.match(/function\s+([a-zA-Z0-9_]+)/);
  if (m) lines.push(`MINT_FUNC=${m[1]}`);
  lines.push(`MINT_FUNC_SIG=${state.mintFuncSig}`);
  lines.push(`ABI_OVERRIDE=${state.abiOverride}`);
  lines.push('');
  lines.push(`# === Parameter Mint ===`);
  lines.push(`MINT_PRICE=${state.mintPrice}`);
  lines.push(`MINT_AMOUNT=${state.mintAmount}`);
  lines.push(`GAS_LIMIT=${state.gasLimit}`);
  lines.push(`GAS_PRICE_GWEI=`);
  lines.push('');
  lines.push(`# === Mode ===`);
  lines.push(`MODE=simple`);
  lines.push(`PRIVATE_KEY=${process.env.PRIVATE_KEY || ''}`);
  lines.push(`PRIVATE_KEYS=`);
  lines.push(`TX_DELAY_MS=2500`);
  lines.push('');
  lines.push(`# === Retry / Backoff ===`);
  lines.push(`RETRY_ATTEMPTS=${state.retries}`);
  lines.push(`RETRY_BACKOFF_MS=2000`);
  lines.push(`RETRY_BACKOFF_MULTIPLIER=1.6`);
  lines.push('');
  lines.push(`# === Gas bump saat retry ===`);
  lines.push(`GAS_BUMP_PERCENT=15`);
  lines.push('');
  lines.push(`# === (Opsional) EIP-1559 override ===`);
  lines.push(`MAX_FEE_GWEI=${state.maxFee ?? ''}`);
  lines.push(`MAX_PRIORITY_GWEI=${state.maxPrio ?? ''}`);
  fs.writeFileSync(ENV_PATH, lines.join('\n'), 'utf8');
  console.log(C.green('\nTersimpan ke .env\n'));
}

(async () => {
  await mainMenu();
})();
