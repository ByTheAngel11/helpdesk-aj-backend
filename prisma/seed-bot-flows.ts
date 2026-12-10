import {
  PrismaClient,
  BotNodeType
} from '@prisma/client';

const prisma = new PrismaClient();

interface Topic {
  label: string;
  response: string;
}

interface Flow {
  name: string;
  introduction: string;
  topics: Topic[];
}

const flows: Flow[] = [
  {
    name: 'Consulta de pedido',
    introduction:
      '¡Hola! Puedo ayudarte a consultar el estado de tus pedidos, retrasos y cancelaciones. ¿Qué necesitas?',
    topics: [
      {
        label: 'Consultar estado del pedido',
        response:
          'Puedes consultar el estado de tu pedido desde Tienda y pedidos. Si eres invitado, verifica primero tu correo electrónico. Ten disponible tu número de pedido.'
      },
      {
        label: 'Pedido retrasado',
        response:
          'Consulta primero el estado de tu pedido. Si ya fue enviado y todavía no lo recibes, puedes solicitar atención humana para revisar el seguimiento.'
      },
      {
        label: 'Cancelar pedido',
        response:
          'La posibilidad de cancelar un pedido depende de su estado. Proporciona el número de pedido a un agente para que revise tu solicitud.'
      }
    ]
  },
  {
    name: 'Devoluciones y garantías',
    introduction:
      'Puedo orientarte sobre devoluciones, garantías y problemas con los productos recibidos. ¿En qué puedo ayudarte?',
    topics: [
      {
        label: 'Solicitar devolución',
        response:
          'Para solicitar una devolución necesitas el número de pedido y el motivo de la solicitud. Conserva el producto y su documentación. Un agente revisará si procede la devolución.'
      },
      {
        label: 'Consultar garantía',
        response:
          'Para solicitar una garantía necesitas identificar tu pedido y describir el problema del producto. Puedes adjuntar fotografías como evidencia durante la atención humana.'
      },
      {
        label: 'Producto defectuoso',
        response:
          'Lamentamos que tu producto presente problemas. Conserva el comprobante del pedido, describe el defecto y prepara fotografías. Un agente puede ayudarte a revisar la garantía.'
      },
      {
        label: 'Producto incorrecto',
        response:
          'Comprueba los productos registrados en tu pedido. Si recibiste un artículo diferente, conserva el embalaje y toma fotografías para registrar una solicitud de soporte.'
      }
    ]
  },
  {
    name: 'Contacto con un agente',
    introduction:
      'Bienvenido al centro de soporte. Puedes solicitar atención personalizada o conocer cómo funciona el servicio.',
    topics: [
      {
        label: 'Consultar horarios',
        response:
          'Nuestro horario inicial de atención es de lunes a viernes, de 9:00 a 18:00 horas. Puedes registrar solicitudes fuera del horario laboral.'
      },
      {
        label: 'Consultar seguimiento',
        response:
          'Puedes consultar el estado de tus solicitudes desde Mis tickets. Allí encontrarás el historial, las respuestas y la solución registrada.'
      }
    ]
  }
];

async function main(): Promise<void> {
  for (const definition of flows) {
    await prisma.$transaction(async tx => {
      let flow = await tx.botFlow.findFirst({
        where: { name: definition.name }
      });

      if (!flow) {
        flow = await tx.botFlow.create({
          data: { name: definition.name }
        });
      }

      const lastVersion = await tx.botFlowVersion.findFirst({
        where: { flowId: flow.id },
        orderBy: { versionNumber: 'desc' }
      });

      const version = await tx.botFlowVersion.create({
        data: {
          flowId: flow.id,
          versionNumber:
            (lastVersion?.versionNumber ?? 0) + 1
        }
      });

      const start = await tx.botNode.create({
        data: {
          versionId: version.id,
          nodeType: BotNodeType.CHOICE,
          content: definition.introduction,
          isStart: true
        }
      });

      const handoff = await tx.botNode.create({
        data: {
          versionId: version.id,
          nodeType: BotNodeType.HANDOFF,
          content:
            'Te comunicaremos con un agente. Completa los datos de tu solicitud.'
        }
      });

      const end = await tx.botNode.create({
        data: {
          versionId: version.id,
          nodeType: BotNodeType.END,
          content:
            'Gracias por utilizar Helpdesk AJ. Estamos para ayudarte.'
        }
      });

      let sortOrder = 1;

      for (const topic of definition.topics) {
        const answer = await tx.botNode.create({
          data: {
            versionId: version.id,
            nodeType: BotNodeType.CHOICE,
            content:
              `${topic.response}\n\n¿Esta información resolvió tu consulta?`
          }
        });

        await tx.botOption.create({
          data: {
            nodeId: start.id,
            label: topic.label,
            nextNodeId: answer.id,
            sortOrder: sortOrder++
          }
        });

        await tx.botOption.createMany({
          data: [
            {
              nodeId: answer.id,
              label: 'Sí',
              nextNodeId: end.id,
              sortOrder: 1
            },
            {
              nodeId: answer.id,
              label: 'No',
              nextNodeId: handoff.id,
              sortOrder: 2
            },
            {
              nodeId: answer.id,
              label: 'Volver al menú',
              nextNodeId: start.id,
              sortOrder: 3
            },
            {
              nodeId: answer.id,
              label: 'Hablar con un agente',
              nextNodeId: handoff.id,
              sortOrder: 4
            }
          ]
        });
      }

      await tx.botOption.createMany({
        data: [
          {
            nodeId: start.id,
            label: 'Hablar con un agente',
            nextNodeId: handoff.id,
            sortOrder: sortOrder++
          },
          {
            nodeId: start.id,
            label: 'Finalizar',
            nextNodeId: end.id,
            sortOrder
          }
        ]
      });

      await tx.botFlowVersion.update({
        where: { id: version.id },
        data: { publishedAt: new Date() }
      });

      await tx.botFlow.update({
        where: { id: flow.id },
        data: {
          publishedVersionId: version.id,
          isActive: true
        }
      });

      console.log(
        `${definition.name}: versión ${version.versionNumber} publicada`
      );
    }, {
      maxWait: 15000,
      timeout: 60000
    });
  }
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });