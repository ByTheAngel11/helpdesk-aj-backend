import { PrismaClient, Role, Priority, BotNodeType } from '@prisma/client';
import { hash } from 'bcryptjs';
const prisma = new PrismaClient();

async function main() {
  const required = ['SEED_ADMIN_PASSWORD','SEED_AGENT_PASSWORD','SEED_CUSTOMER_PASSWORD'] as const;
  for (const key of required) {
    const value = process.env[key];
    if (!value || value.startsWith('CAMBIAR_') || value.length < 12) throw new Error(`Configura ${key} (mínimo 12 caracteres)`);
  }
  const people = [
    { email:'admin@helpdeskaj.test', name:'Administrador Demo', role:Role.ADMIN, pass:process.env.SEED_ADMIN_PASSWORD! },
    { email:'agente@helpdeskaj.test', name:'Agente Demo', role:Role.AGENT, pass:process.env.SEED_AGENT_PASSWORD! },
    { email:'cliente@helpdeskaj.test', name:'Cliente Demo', role:Role.CUSTOMER, pass:process.env.SEED_CUSTOMER_PASSWORD! },
  ];
  const accounts = [];
  for (const p of people) {
    const passwordHash=await hash(p.pass,12);
    const user=await prisma.user.upsert({where:{email:p.email},update:{name:p.name,role:p.role,isActive:true},create:{email:p.email,name:p.name,role:p.role,passwordHash}});
    accounts.push(user);
  }
  for (const user of accounts.filter(u=>u.role!==Role.CUSTOMER)) {
    await prisma.agent.upsert({where:{userId:user.id},update:{capacity:5},create:{userId:user.id,capacity:5}});
  }
  const targets: Array<[Priority,number,number]> = [
    [Priority.LOW,1440,4320],[Priority.MEDIUM,480,1440],[Priority.HIGH,120,480],[Priority.CRITICAL,30,240]
  ];
  for (const [priority,firstResponseMinutes,resolutionMinutes] of targets) {
    await prisma.slaPolicy.upsert({where:{priority},update:{firstResponseMinutes,resolutionMinutes},create:{priority,firstResponseMinutes,resolutionMinutes}});
  }
  await prisma.systemSetting.upsert({where:{id:1},update:{timezone:'America/Mexico_City'},create:{id:1,timezone:'America/Mexico_City'}});
  await prisma.assignmentRotation.upsert({where:{id:1},update:{},create:{id:1}});
  for (let weekday=1;weekday<=5;weekday++) {
    const existing=await prisma.businessHour.findFirst({where:{weekday}});
    if (!existing) await prisma.businessHour.create({data:{weekday,startTime:new Date('1970-01-01T09:00:00Z'),endTime:new Date('1970-01-01T18:00:00Z')}});
  }
  const categories: Array<[string,Priority,boolean]> = [
    ['Consulta de pedido',Priority.LOW,true],['Devoluciones y garantías',Priority.MEDIUM,true],
    ['Producto dañado',Priority.HIGH,true],['Contacto con agente',Priority.MEDIUM,false]
  ];
  for (const [name,defaultPriority,requiresOrder] of categories) {
    await prisma.ticketCategory.upsert({where:{name},update:{defaultPriority,requiresOrder},create:{name,defaultPriority,requiresOrder}});
  }
  const products=[
    {name:'Audífonos inalámbricos',displayPrice:'499.00',description:'Producto de demostración'},
    {name:'Teclado mecánico',displayPrice:'899.00',description:'Producto de demostración'},
    {name:'Ratón ergonómico',displayPrice:'349.00',description:'Producto de demostración'}
  ];
  const seededProducts=[];
  for (const product of products) {
    let row=await prisma.product.findFirst({where:{name:product.name}});
    if (!row) row=await prisma.product.create({data:product});
    seededProducts.push(row);
  }
  const customer=accounts.find(u=>u.role===Role.CUSTOMER)!;
  await prisma.order.upsert({where:{code:'PED-DEMO-001'},update:{},create:{
    code:'PED-DEMO-001',customerUserId:customer.id,simulatedStatus:'Enviado',
    items:{create:[{productId:seededProducts[0].id,quantity:1,unitPrice:'499.00'},{productId:seededProducts[1].id,quantity:1,unitPrice:'899.00'}]}
  }});
  const initialFlows:[string,string,string][]=[
    ['Consulta de pedido','Para consultar un pedido debemos verificar tu identidad.','¿Deseas hablar con un agente?'],
    ['Devoluciones y garantías','Puedes solicitar ayuda con devoluciones y garantías.','¿Quieres que te atienda un agente?'],
    ['Contacto con un agente','Te comunicaremos con un agente disponible.','Solicitando agente humano.']
  ];
  for (const [name,intro,question] of initialFlows) {
    let flow=await prisma.botFlow.findFirst({where:{name}});
    if (flow) continue;
    flow=await prisma.botFlow.create({data:{name}});
    const version=await prisma.botFlowVersion.create({data:{flowId:flow.id,versionNumber:1,publishedAt:new Date()}});
    const start=await prisma.botNode.create({data:{versionId:version.id,nodeType:BotNodeType.MESSAGE,content:intro,isStart:true}});
    const choice=await prisma.botNode.create({data:{versionId:version.id,nodeType:BotNodeType.CHOICE,content:question}});
    const handoff=await prisma.botNode.create({data:{versionId:version.id,nodeType:BotNodeType.HANDOFF,content:'Te transferiremos a un agente.'}});
    const end=await prisma.botNode.create({data:{versionId:version.id,nodeType:BotNodeType.END,content:'Gracias por contactarnos.'}});
    await prisma.botOption.createMany({data:[
      {nodeId:start.id,label:'Continuar',nextNodeId:choice.id,sortOrder:1},
      {nodeId:choice.id,label:'Hablar con un agente',nextNodeId:handoff.id,sortOrder:1},
      {nodeId:choice.id,label:'Finalizar',nextNodeId:end.id,sortOrder:2}
    ]});
    await prisma.botFlow.update({where:{id:flow.id},data:{publishedVersionId:version.id}});
  }
  console.log('Datos semilla de Helpdesk AJ preparados.');
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>prisma.$disconnect());
