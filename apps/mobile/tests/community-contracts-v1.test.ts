import assert from 'node:assert/strict';
import test from 'node:test';
import { communityService } from '../src/services/communityService.js';

test('Mobile Web v1 Alignment: 1. communityService usa tabelas e contratos canônicos com isolamento churchId', async () => {
  const queriedTables: string[] = [];

  const createMockSupabase = () => ({
    from: (table: string) => {
      queriedTables.push(table);
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        neq: () => chain,
        in: () => chain,
        order: async () => {
          if (table === 'events') {
            return {
              data: [
                {
                  id: 'ev-1',
                  church_id: 'church-a',
                  title: 'Culto Paz Kids',
                  event_date: '2026-12-01',
                  start_time: '19:30',
                  event_type: 'kids',
                  requires_registration: true,
                  is_published: true,
                },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        },
        maybeSingle: async () => ({ data: { full_name: 'Líder João' }, error: null }),
        then: (resolve: any) => {
          if (table === 'life_members') {
            return Promise.resolve({
              data: [
                {
                  life_id: 'life-a',
                  lifes: {
                    id: 'life-a',
                    church_id: 'church-a',
                    name: 'Start + Diflen',
                    leader_person_id: 'p-leader',
                    meeting_day: 'quarta',
                    meeting_time: '20:00',
                    is_active: true,
                  },
                },
                {
                  life_id: 'life-other-church',
                  lifes: {
                    id: 'life-other-church',
                    church_id: 'church-b',
                    name: 'Outro Tenant',
                    is_active: true,
                  },
                },
              ],
              error: null,
            }).then(resolve);
          }
          if (table === 'scale_assignments') {
            return Promise.resolve({
              data: [
                {
                  id: 'sa-1',
                  scale_id: 'sc-1',
                  role_name: 'Som',
                  status: 'pending',
                  confirmation_status: 'pending',
                  ministry_scales: {
                    id: 'sc-1',
                    church_id: 'church-a',
                    ministry_id: 'min-1',
                    event_name: 'Culto Domingo',
                    event_date: '2026-11-29',
                    start_time: '18:00',
                    end_time: '20:00',
                    status: 'published',
                    ministries: { name: 'Técnica / Produção' },
                  },
                },
                {
                  id: 'sa-other',
                  scale_id: 'sc-other',
                  role_name: 'Recepção',
                  status: 'pending',
                  ministry_scales: {
                    id: 'sc-other',
                    church_id: 'church-b',
                    ministry_id: 'min-b',
                    event_name: 'Outra Igreja',
                    event_date: '2026-11-29',
                  },
                },
              ],
              error: null,
            }).then(resolve);
          }
          if (table === 'courses') {
            return Promise.resolve({
              data: [
                {
                  id: 'c-1',
                  church_id: 'church-a',
                  title: 'Formação de Cuidadores',
                  workload_hours: 8,
                  is_active: true,
                },
              ],
              error: null,
            }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
        update: () => ({ eq: async () => ({ error: null }) }),
        insert: async () => ({ error: null }),
      };
      return chain;
    },
  });

  const mockSupabase = createMockSupabase();

  const life = await communityService.getMyLife('p-1', 'church-a', mockSupabase);
  assert.equal(life?.name, 'Start + Diflen');
  assert.equal(life?.weekday, 'wednesday');

  const scales = await communityService.getMyScales('p-1', 'church-a', mockSupabase);
  assert.equal(scales.length, 1);
  assert.equal(scales[0]?.ministryName, 'Técnica / Produção');
  assert.equal(scales[0]?.role, 'Som');

  const events = await communityService.getEvents('church-a', 'p-1', mockSupabase);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.category, 'kids');

  const courses = await communityService.getCourses('church-a', 'p-1', mockSupabase);
  assert.equal(courses.length, 1);
  assert.equal(courses[0]?.workloadHours, 8);

  assert.ok(queriedTables.includes('life_members'));
  assert.ok(queriedTables.includes('scale_assignments'));
  assert.ok(!queriedTables.includes('ministry_members'));
});
