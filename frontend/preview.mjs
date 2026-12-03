import { spawn } from 'node:child_process'
const flags=process.argv.slice(2)
function option(name,fallback) {
  const at=flags.indexOf(name)
  return at===-1?fallback:flags[at+1]
}
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname',option('--host','0.0.0.0'),'--port',option('--port',process.env.PORT??'3000')],{stdio:'inherit'})
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>child.kill(signal))
child.on('exit',code=>{process.exitCode=code??0})
