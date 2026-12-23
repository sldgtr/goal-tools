import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../',import.meta.url))
for (const name of ['codex','claude-code','opencode','dsh']) {
  const out = join(root,'dist',name)
  mkdirSync(out,{recursive:true})
  cpSync(join(root,'adapters',name),out,{recursive:true})
  cpSync(join(root,'LICENSE'),join(out,'LICENSE'))
  const mcp = ['codex','claude-code'].includes(name)
  for (const file of mcp ? ['goal','state','mcp','hook'] : ['goal'])
    cpSync(join(root,'packages/core',file+'.mjs'),join(out,'packages/core',file+'.mjs'))
  if (name === 'dsh') {
    cpSync(join(root,'tests/dsh-goal.test.mjs'),join(out,'tests/dsh-goal.test.mjs'))
    writeFileSync(join(out,'.gitignore'), 'node_modules/\n.env*\n*.log\n*.tgz\n.DS_Store\n')
  }
  for (const file of ['index.mjs','mcp-server.mjs','hooks/stop-hook.mjs','tests/dsh-goal.test.mjs']) {
    const path = join(out,file)
    if (!existsSync(path)) continue
    const source = readFileSync(path,'utf8').replace('../../../packages/core/', '../packages/core/')
      .replace('../../packages/core/', './packages/core/').replace('../adapters/dsh/index.mjs','../index.mjs')
    writeFileSync(path,source)
  }
  console.log('Built dist/' + name)
}
