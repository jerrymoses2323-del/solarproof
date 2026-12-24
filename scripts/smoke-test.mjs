import crypto from 'crypto'
import {
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  BASE_FEE,
} from '@stellar/stellar-sdk'
import {
  getRpcServer,
  NETWORKS,
  addressToScVal,
  amountToScVal,
  bytesToScVal,
  kwhToStroops,
  nativeToScVal,
} from '@solarproof/stellar'

function loadEnv(name, required = true) {
  const value = process.env[name]
  if (required && !value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

function stringToScVal(value) {
  return nativeToScVal(value, { type: 'string' })
}

async function buildAndSubmit({server, secret, contractId, method, args, network}) {
  const keypair = Keypair.fromSecret(secret)
  const account = await server.getAccount(keypair.publicKey())
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORKS[network].networkPassphrase,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build()

  tx.sign(keypair)
  const envelope = tx.toEnvelope().toXDR('base64')
  const result = await server.sendTransaction(envelope)
  return result
}

async function verifyAnchor({server, secret, contractId, readingHash, network}) {
  console.log('Verifying audit anchor on audit_registry...')
  return buildAndSubmit({
    server,
    secret,
    contractId,
    method: 'verify',
    network,
    args: [bytesToScVal(readingHash)],
  })
}

async function checkTokenBalance({server, secret, contractId, account, network}) {
  console.log('Checking energy token balance for recipient...')
  return buildAndSubmit({
    server,
    secret,
    contractId,
    method: 'balance',
    network,
    args: [addressToScVal(account)],
  })
}

function resolveBaseUrl() {
  const raw = loadEnv('SOLARPROOF_URL', false) || loadEnv('STAGING_URL', false)
  if (!raw) {
    throw new Error('Missing required environment variable: SOLARPROOF_URL or STAGING_URL')
  }
  return raw.replace(/\/+$/, '')
}

async function httpCheck(url, options = {}) {
  const response = await fetch(url, options)
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${options.method || 'GET'} ${url}: ${body.slice(0, 500)}`)
  }
  return { response, body }
}

async function runStagingHttpChecks() {
  const baseUrl = resolveBaseUrl()
  const meterKey = loadEnv('SMOKE_METER_API_KEY', false) || loadEnv('TEST_METER_KEY', false)
  if (!meterKey) {
    throw new Error('Missing required environment variable: SMOKE_METER_API_KEY or TEST_METER_KEY')
  }

  console.log(`Checking ${baseUrl}/api/health ...`)
  const health = await httpCheck(`${baseUrl}/api/health`)
  console.log('Health response:', health.body.slice(0, 500))

  console.log(`Checking ${baseUrl}/verify ...`)
  const verify = await httpCheck(`${baseUrl}/verify`)
  console.log('Verify response:', verify.body.slice(0, 500))

  console.log(`Submitting test reading to ${baseUrl}/api/readings ...`)
  const readingPayload = {
    meterId: process.env.SMOKE_METER_ID || 'STAGING-METER-001',
    kwh: 1,
    timestamp: new Date().toISOString(),
    source: 'smoke-test',
  }
  const readings = await httpCheck(`${baseUrl}/api/readings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': meterKey,
      Authorization: `Bearer ${meterKey}`,
    },
    body: JSON.stringify(readingPayload),
  })
  console.log('Readings response:', readings.body.slice(0, 500))

  console.log('Staging HTTP smoke checks completed successfully.')
}

async function run() {
  if (process.env.SMOKE_TARGET === 'http' || (!process.env.SMOKE_METER_SECRET_KEY && (process.env.SOLARPROOF_URL || process.env.STAGING_URL))) {
    await runStagingHttpChecks()
    return
  }

  const network = process.env.SMOKE_NETWORK || 'testnet'
  const server = getRpcServer(network)

  const meterSecret = loadEnv('SMOKE_METER_SECRET_KEY')
  const minterSecret = loadEnv('SMOKE_TOKEN_MINTER_SECRET_KEY')
  const energyTokenId = loadEnv('ENERGY_TOKEN_ID')
  const auditRegistryId = loadEnv('AUDIT_REGISTRY_ID')

  const meterKeypair = Keypair.fromSecret(meterSecret)
  const recipientKeypair = Keypair.random()

  const readingHash = crypto.randomBytes(32)
  const signature = meterKeypair.sign(readingHash)
  const meterId = 'STAGING-METER-001'
  const kwh = 1
  const kwhStroops = kwhToStroops(kwh)
  const timestamp = BigInt(Math.floor(Date.now() / 1000))

  console.log('Submitting audit anchor to audit_registry...')
  const anchorResult = await buildAndSubmit({
    server,
    secret: meterSecret,
    contractId: auditRegistryId,
    method: 'anchor',
    network,
    args: [
      bytesToScVal(readingHash),
      bytesToScVal(meterKeypair.rawPublicKey()),
      bytesToScVal(signature),
      amountToScVal(kwhStroops),
      stringToScVal(meterId),
      nativeToScVal(timestamp, { type: 'u64' }),
    ],
  })

  console.log('Audit anchor transaction result:', JSON.stringify(anchorResult, null, 2))

  await verifyAnchor({
    server,
    secret: meterSecret,
    contractId: auditRegistryId,
    readingHash,
    network,
  })

  console.log('Minting energy certificate token...')
  const mintResult = await buildAndSubmit({
    server,
    secret: minterSecret,
    contractId: energyTokenId,
    method: 'mint',
    network,
    args: [
      addressToScVal(recipientKeypair.publicKey()),
      amountToScVal(kwhStroops),
    ],
  })

  console.log('Mint transaction result:', JSON.stringify(mintResult, null, 2))

  await checkTokenBalance({
    server,
    secret: minterSecret,
    contractId: energyTokenId,
    account: recipientKeypair.publicKey(),
    network,
  })

  console.log(`Certificate minted to ${recipientKeypair.publicKey()}`)
  console.log('Smoke test completed successfully.')
}

run().catch((err) => {
  console.error('Smoke test failed:', err)
  process.exit(1)
})
