import type { BotAdminRepository, BotGraphNodeInput } from '../domain/ports/BotAdminRepository';
import { BotAdminError } from '../domain/ports/BotAdminRepository';

function validateGraph(nodes: BotGraphNodeInput[]): void {
  if (nodes.length < 2 || nodes.length > 100) {
    throw new BotAdminError(400, 'El flujo debe contener entre 2 y 100 nodos');
  }

  const byKey = new Map(nodes.map(node => [node.key, node]));
  if (byKey.size !== nodes.length) {
    throw new BotAdminError(400, 'Las claves de los nodos deben ser únicas');
  }

  const starts = nodes.filter(node => node.isStart);
  if (starts.length !== 1) {
    throw new BotAdminError(400, 'El flujo debe tener exactamente un nodo inicial');
  }

  for (const node of nodes) {
    if (node.nodeType === 'END' || node.nodeType === 'HANDOFF') {
      if (node.options.length !== 0) {
        throw new BotAdminError(400, 'Los nodos terminales no pueden tener opciones');
      }
      continue;
    }

    if (node.nodeType === 'TEXT_INPUT' && node.options.length !== 1) {
      throw new BotAdminError(400, 'Los nodos de texto deben tener exactamente un destino');
    }

    if ((node.nodeType === 'CHOICE' || node.nodeType === 'MESSAGE') && node.options.length === 0) {
      throw new BotAdminError(400, 'Los nodos interactivos deben tener al menos una opción');
    }

    const optionKeys = new Set<string>();
    for (const option of node.options) {
      if (!option.label.trim() || option.label.length > 160) {
        throw new BotAdminError(400, 'Cada opción debe tener una etiqueta válida');
      }
      if (optionKeys.has(option.key)) {
        throw new BotAdminError(400, 'Las claves de opciones deben ser únicas dentro del nodo');
      }
      optionKeys.add(option.key);
      if (option.nextKey !== null && !byKey.has(option.nextKey)) {
        throw new BotAdminError(400, 'Una opción apunta a un nodo inexistente');
      }
    }
  }

  const visited = new Set<string>();
  const active = new Set<string>();
  const visit = (key: string): void => {
    if (active.has(key)) throw new BotAdminError(400, 'El flujo no puede contener ciclos');
    if (visited.has(key)) return;
    active.add(key);
    const node = byKey.get(key)!;
    for (const option of node.options) {
      if (option.nextKey) visit(option.nextKey);
    }
    active.delete(key);
    visited.add(key);
  };
  visit(starts[0].key);

  if (visited.size !== nodes.length) {
    throw new BotAdminError(400, 'Todos los nodos deben ser alcanzables desde el inicio');
  }

  if (!nodes.some(node => node.nodeType === 'END' || node.nodeType === 'HANDOFF')) {
    throw new BotAdminError(400, 'El flujo debe incluir al menos una salida');
  }
}

export class BotAdminService {
  constructor(private readonly repository: BotAdminRepository) {}

  list() { return this.repository.list(); }
  get(flowId: string) { return this.repository.get(flowId); }

  create(name: string, actorId: string) {
    const normalized = name.trim();
    if (normalized.length < 3 || normalized.length > 120) {
      throw new BotAdminError(400, 'El nombre debe contener entre 3 y 120 caracteres');
    }
    return this.repository.create(normalized, actorId);
  }

  createDraft(flowId: string, actorId: string) {
    return this.repository.createDraft(flowId, actorId);
  }

  saveDraft(versionId: string, nodes: BotGraphNodeInput[], actorId: string) {
    validateGraph(nodes);
    return this.repository.saveDraft(versionId, nodes, actorId);
  }

  publish(versionId: string, actorId: string) {
    return this.repository.publish(versionId, actorId);
  }

  setActive(flowId: string, isActive: boolean, actorId: string) {
    return this.repository.setActive(flowId, isActive, actorId);
  }
}
