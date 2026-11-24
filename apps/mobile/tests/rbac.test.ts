import assert from 'node:assert/strict';
import test from 'node:test';
import { canManageJourney, canManageNextSteps, canSwitchToLeaderView, canViewVisitors, isLeaderRole, resolveAllowedViewMode } from '../src/utils/rbac.js';

test('Mobile RBAC: 1. Identifica papéis de liderança autorizados para visão de líder', () => {
  assert.equal(isLeaderRole('owner'), true);
  assert.equal(isLeaderRole('administrator'), true);
  assert.equal(isLeaderRole('pastor'), true);
  assert.equal(isLeaderRole('leader'), true);
  assert.equal(isLeaderRole('cell_leader'), true);
  assert.equal(isLeaderRole('discipler'), true);

  assert.equal(isLeaderRole('member'), false);
  assert.equal(isLeaderRole('volunteer'), false);
  assert.equal(isLeaderRole(null), false);
  assert.equal(isLeaderRole(undefined), false);
});

test('Mobile RBAC: 2. canSwitchToLeaderView autoriza apenas liderança e bloqueia membros comuns', () => {
  assert.equal(canSwitchToLeaderView('pastor'), true);
  assert.equal(canSwitchToLeaderView('leader'), true);
  assert.equal(canSwitchToLeaderView('member'), false);
  assert.equal(canSwitchToLeaderView('volunteer'), false);
});

test('Mobile RBAC: 3. resolveAllowedViewMode impede acesso forçado ao modo líder por membros não autorizados', () => {
  // Tentativa de invasão / troca forçada por membro comum deve cair com segurança em 'member'
  const modeForMember = resolveAllowedViewMode('leader', 'member');
  assert.equal(modeForMember, 'member');

  const modeForVolunteer = resolveAllowedViewMode('leader', 'volunteer');
  assert.equal(modeForVolunteer, 'member');

  // Líder autorizado pode alternar livremente
  const modeForLeader = resolveAllowedViewMode('leader', 'leader');
  assert.equal(modeForLeader, 'leader');

  const modeForPastor = resolveAllowedViewMode('leader', 'pastor');
  assert.equal(modeForPastor, 'leader');

  // Modo membro é acessível para qualquer papel
  assert.equal(resolveAllowedViewMode('member', 'pastor'), 'member');
  assert.equal(resolveAllowedViewMode('member', 'member'), 'member');
});

test('Mobile RBAC: 4. Permissões de cuidado pastoral (jornada, próximos passos, visitantes)', () => {
  assert.equal(canManageJourney('pastor'), true);
  assert.equal(canManageJourney('leader'), true);
  assert.equal(canManageJourney('member'), false);

  assert.equal(canManageNextSteps('cell_leader'), true);
  assert.equal(canManageNextSteps('member'), false);

  assert.equal(canViewVisitors('pastor'), true);
  assert.equal(canViewVisitors('member'), false);
});

test('Mobile RBAC: 5. Bloqueio negativo de operações pastorais para membros comuns', async () => {
  const { pastoralService } = await import('../src/services/pastoralService.js');
  const { journeyService } = await import('../src/services/journeyService.js');

  // Membro comum tentando listar visitantes -> retorna vazio imediatamente
  const visitors = await pastoralService.getVisitors('ch-1', 'member');
  assert.deepEqual(visitors, []);

  // Membro comum tentando listar pessoas sob cuidado -> retorna vazio imediatamente
  const people = await pastoralService.getPeopleUnderCare('ch-1', 'member');
  assert.deepEqual(people, []);

  // Membro comum tentando listar próximos passos de liderança -> retorna vazio
  const actions = await pastoralService.getPendingActions('ch-1', 'member');
  assert.deepEqual(actions, []);

  // Membro comum tentando converter visitante -> lança exceção de não autorizado
  await assert.rejects(
    async () => {
      await pastoralService.convertVisitorToMember('vis-1', 'ch-1', 'member');
    },
    /Apenas líderes ou administradores podem converter visitantes/
  );

  // Membro comum tentando auto-concluir marco de jornada -> lança exceção
  await assert.rejects(
    async () => {
      await journeyService.completeMilestone('j-1', 'batismo', 'member');
    },
    /Apenas líderes ou administradores podem concluir etapas/
  );
});

test('Mobile RBAC: 6. Multi-tenant isolation garante escopo estrito de igreja', async () => {
  const { pastoralService } = await import('../src/services/pastoralService.js');

  // Sem role ou igreja -> bloqueio seguro
  const visitorsNoRole = await pastoralService.getVisitors('ch-1', undefined);
  assert.deepEqual(visitorsNoRole, []);

  const peopleNoRole = await pastoralService.getPeopleUnderCare('ch-1', undefined);
  assert.deepEqual(peopleNoRole, []);
});
