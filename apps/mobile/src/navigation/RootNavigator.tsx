import React from 'react';
import { StyleSheet, View } from '../components/native.js';
import { TabBar } from '../components/TabBar.js';
import { useAuth } from '../context/AuthContext.js';
import { useRoleView } from '../context/RoleViewContext.js';
import { LoginScreen } from '../screens/auth/LoginScreen.js';
import { ActionsScreen } from '../screens/leader/ActionsScreen.js';
import { LeaderHomeScreen } from '../screens/leader/LeaderHomeScreen.js';
import { PeopleUnderCareScreen } from '../screens/leader/PeopleUnderCareScreen.js';
import { PersonDetailScreen } from '../screens/leader/PersonDetailScreen.js';
import { VisitorsScreen } from '../screens/leader/VisitorsScreen.js';
import { CommunityScreen } from '../screens/member/CommunityScreen.js';
import { GiftsResultScreen } from '../screens/member/GiftsResultScreen.js';
import { GiftsTestScreen } from '../screens/member/GiftsTestScreen.js';
import { JourneyScreen } from '../screens/member/JourneyScreen.js';
import { MemberHomeScreen } from '../screens/member/MemberHomeScreen.js';
import { MemberProfileScreen } from '../screens/member/MemberProfileScreen.js';
import { authService } from '../services/authService.js';
import { communityService, evaluateMinistryCriteria } from '../services/communityService.js';
import { giftsService } from '../services/giftsService.js';
import { journeyService } from '../services/journeyService.js';
import { pastoralService } from '../services/pastoralService.js';
import { photoService } from '../services/photoService.js';
import { pushNotificationService } from '../services/pushNotificationService.js';
import { COLORS } from '../theme/tokens.js';
import { ActiveChurch, ChurchMembership, ChurchRole, UserProfile } from '../types/auth.js';
import { Course } from '../types/courses.js';
import { ChurchEvent } from '../types/events.js';
import { SpiritualGiftsTestResult } from '../types/gifts.js';
import { JourneyMilestone, PersonJourney, TimelineEvent } from '../types/journey.js';
import { LifeGroup, LifeMeeting, LifeMember, LifeWorshipSong } from '../types/lifes.js';
import { Ministry } from '../types/ministries.js';
import { NextStepAction, PersonUnderCare, VisitorRecord } from '../types/pastoral.js';
import { ScaleAssignment } from '../types/scales.js';
import { safeUseEffect, safeUseState } from '../utils/state.js';

export const RootNavigator: React.FC = () => {
  const { session, user, activeChurch, churches, switchChurch, setActiveChurch, login, logout, isLoading, error } = useAuth();
  const { currentView, canSwitch, toggleView } = useRoleView();

  const [activeTabKey, setActiveTabKey] = safeUseState<string>('home');
  const [selectedPersonId, setSelectedPersonId] = safeUseState<string | null>(null);
  const [actionInitialPersonId, setActionInitialPersonId] = safeUseState<string | null>(null);
  const [actionInitialCreating, setActionInitialCreating] = safeUseState<boolean>(false);
  const [autoLinkedChurchId, setAutoLinkedChurchId] = safeUseState<string | null>(null);

  // Domain states
  const [journey, setJourney] = safeUseState<PersonJourney | null>(null);
  const [churchMilestones, setChurchMilestones] = safeUseState<JourneyMilestone[]>([]);
  const [selectedPersonJourney, setSelectedPersonJourney] = safeUseState<PersonJourney | null>(null);
  const [selectedPersonGifts, setSelectedPersonGifts] = safeUseState<SpiritualGiftsTestResult | null>(null);
  const [liveUserProfile, setLiveUserProfile] = safeUseState<UserProfile | null>(null);
  const [timeline, setTimeline] = safeUseState<TimelineEvent[]>([]);
  const [giftsResult, setGiftsResult] = safeUseState<SpiritualGiftsTestResult | null>(null);
  const [people, setPeople] = safeUseState<PersonUnderCare[]>([]);
  const [pendingActions, setPendingActions] = safeUseState<NextStepAction[]>([]);
  const [myNextSteps, setMyNextSteps] = safeUseState<NextStepAction[]>([]);
  const [visitors, setVisitors] = safeUseState<VisitorRecord[]>([]);

  // Community states
  const [myLife, setMyLife] = safeUseState<LifeGroup | null>(null);
  const [lifeMeetings, setLifeMeetings] = safeUseState<LifeMeeting[]>([]);
  const [lifeMembers, setLifeMembers] = safeUseState<LifeMember[]>([]);
  const [lifeWorshipSongs, setLifeWorshipSongs] = safeUseState<LifeWorshipSong[]>([]);
  const [myMinistries, setMyMinistries] = safeUseState<Ministry[]>([]);
  const [churchMinistries, setChurchMinistries] = safeUseState<Ministry[]>([]);
  const [myScales, setMyScales] = safeUseState<ScaleAssignment[]>([]);
  const [events, setEvents] = safeUseState<ChurchEvent[]>([]);
  const [courses, setCourses] = safeUseState<Course[]>([]);

  // Reset detail selection and load domain data when active church changes
  safeUseEffect(() => {
    setSelectedPersonId(null);
    setSelectedPersonJourney(null);
    setSelectedPersonGifts(null);
    setActionInitialPersonId(null);
    setLiveUserProfile(null);

    if (!user || !activeChurch) {
      setJourney(null);
      setChurchMilestones([]);
      setTimeline([]);
      setGiftsResult(null);
      setPeople([]);
      setPendingActions([]);
      setMyNextSteps([]);
      setVisitors([]);
      setMyLife(null);
      setLifeMeetings([]);
      setLifeMembers([]);
      setLifeWorshipSongs([]);
      setMyMinistries([]);
      setChurchMinistries([]);
      setMyScales([]);
      setEvents([]);
      setCourses([]);
      return;
    }

    let isMounted = true;
    const churchId = activeChurch.id;
    const userId = user.id;
    const personId = activeChurch.personId;
    const callerRole = activeChurch.role;
    const effectivePersonId = personId || userId;

    // Auto-vincular ficha person_id na igreja ativa quando ainda estiver ausente
    if (!personId && autoLinkedChurchId !== churchId) {
      setAutoLinkedChurchId(churchId);
      authService
        .linkChurchPerson(churchId)
        .then((res) => {
          if (isMounted && res?.personId && typeof setActiveChurch === 'function') {
            setActiveChurch({ ...activeChurch, personId: res.personId });
          }
        })
        .catch(() => {
          // Vinculação automática é best-effort
        });
    }

    // Best-effort push token registration scoped to user + active church
    pushNotificationService.registerDevicePushToken(userId, churchId).catch(() => {});

    // Load Church Milestones Catalog
    journeyService.getChurchMilestones(churchId).then((m) => {
      if (isMounted) setChurchMilestones(m);
    });

    // Load Journey & Personal Next Steps
    if (personId) {
      journeyService.getMyJourney(personId, churchId).then((j) => {
        if (isMounted) setJourney(j);
      });
      journeyService.getTimeline(personId, churchId, callerRole).then((t) => {
        if (isMounted) setTimeline(t);
      });
      pastoralService.getMyNextSteps(personId, churchId, callerRole).then((ns) => {
        if (isMounted) setMyNextSteps(ns);
      });
    } else {
      setJourney(null);
      setTimeline([]);
      setMyNextSteps([]);
    }

    // Load Gifts Draft / Last Result
    giftsService.getLastResult(effectivePersonId, churchId, { userProfileId: userId }).then((r) => {
      if (isMounted) setGiftsResult(r || null);
    });

    // Load Community (Life + Meetings + Members, Ministries, Scales, Events with personId, Courses with personId)
    communityService.getMyLife(effectivePersonId, churchId).then((l) => {
      if (!isMounted) return;
      setMyLife(l);
      if (l?.id) {
        communityService.getLifeMeetings(l.id, churchId).then((mt) => {
          if (isMounted) setLifeMeetings(mt);
        });
        communityService.getLifeMembers(l.id, churchId).then((mb) => {
          if (isMounted) setLifeMembers(mb);
        });
        communityService.getLifeWorshipSongs(l.id, churchId).then((songs) => {
          if (isMounted) setLifeWorshipSongs(songs);
        });
      } else {
        setLifeMeetings([]);
        setLifeMembers([]);
        setLifeWorshipSongs([]);
      }
    });
    communityService.getMyMinistries(effectivePersonId, churchId).then((m) => {
      if (isMounted) setMyMinistries(m);
    });
    communityService.getChurchMinistriesWithCriteria(churchId, effectivePersonId).then((cm) => {
      if (isMounted) setChurchMinistries(cm);
    });
    communityService.getMyScales(effectivePersonId, churchId).then((s) => {
      if (isMounted) setMyScales(s);
    });
    communityService.getEvents(churchId, effectivePersonId).then((e) => {
      if (isMounted) setEvents(e);
    });
    communityService.getCourses(churchId, effectivePersonId).then((c) => {
      if (isMounted) setCourses(c);
    });

    // Load Leader Data if authorized
    if (canSwitch) {
      pastoralService.getPeopleUnderCare(churchId, callerRole, effectivePersonId).then((p) => {
        if (isMounted) setPeople(p);
      });
      pastoralService.getPendingActions(churchId, callerRole, effectivePersonId).then((a) => {
        if (isMounted) setPendingActions(a);
      });
      pastoralService.getVisitors(churchId, callerRole).then((v) => {
        if (isMounted) setVisitors(v);
      });
    } else {
      setPeople([]);
      setPendingActions([]);
      setVisitors([]);
    }

    return () => {
      isMounted = false;
    };
  }, [user?.id, activeChurch?.id, activeChurch?.personId, activeChurch?.role, canSwitch]);

  // Load selected person journey and gifts when viewing details
  safeUseEffect(() => {
    if (!selectedPersonId || !activeChurch) {
      setSelectedPersonJourney(null);
      setSelectedPersonGifts(null);
      return;
    }

    let isMounted = true;
    journeyService.getMyJourney(selectedPersonId, activeChurch.id).then((j) => {
      if (isMounted) setSelectedPersonJourney(j);
    });

    const isViewingSelf = selectedPersonId === activeChurch.personId;
    pastoralService.getPersonGifts(
      selectedPersonId,
      activeChurch.id,
      activeChurch.role,
      activeChurch.personId || user?.id,
      {
        userProfileId: isViewingSelf ? user?.id : undefined,
        isSelf: isViewingSelf,
      }
    ).then((g) => {
      if (isMounted) setSelectedPersonGifts(g);
    });

    return () => {
      isMounted = false;
    };
  }, [selectedPersonId, activeChurch?.id]);

  if (!session || !user) {
    return React.createElement(LoginScreen, {
      onLogin: login,
      isLoading,
      errorMessage: error,
    });
  }

  // Selected person detail view (Leader 360)
  if (selectedPersonId) {
    const foundPerson = people.find((p) => p.id === selectedPersonId);
    const selectedPerson: PersonUnderCare = foundPerson
      ? {
          ...foundPerson,
          role: selectedPersonId === activeChurch?.personId ? activeChurch.role : foundPerson.role,
        }
      : {
          id: selectedPersonId,
          churchId: activeChurch?.id || '',
          fullName: selectedPersonId === activeChurch?.personId ? (user?.fullName || 'Responsável') : 'Membro',
          role: selectedPersonId === activeChurch?.personId ? (activeChurch?.role || 'owner') : 'member',
          journeyStarted: Boolean(selectedPersonJourney),
          journeyProgress: selectedPersonJourney?.progressPercentage || 0,
          pendingActionsCount: 0,
          hasOverdueAction: false,
        };

    return React.createElement(PersonDetailScreen, {
      person: selectedPerson,
      journey: selectedPersonJourney,
      gifts: selectedPersonGifts,
      actions: pendingActions.filter((a) => a.personId === selectedPersonId),
      callerRole: activeChurch?.role,
      onStartJourney: async (personId) => {
        if (!activeChurch) return;
        const newJ = await journeyService.startJourney(personId, activeChurch.id);
        setSelectedPersonJourney(newJ);
        // Refresh people list so leader screen reflects updated progress
        const refreshedPeople = await pastoralService.getPeopleUnderCare(
          activeChurch.id,
          activeChurch.role,
          activeChurch.personId || user.id
        );
        setPeople(refreshedPeople);
      },
      onStartMilestone: async (journeyId, code) => {
        await journeyService.startMilestone(journeyId, code, activeChurch?.role);
        if (activeChurch) {
          const updated = await journeyService.getMyJourney(selectedPersonId, activeChurch.id);
          setSelectedPersonJourney(updated);
          const refreshedPeople = await pastoralService.getPeopleUnderCare(
            activeChurch.id,
            activeChurch.role,
            activeChurch.personId || user.id
          );
          setPeople(refreshedPeople);
        }
      },
      onCompleteMilestone: async (journeyId, code) => {
        await journeyService.completeMilestone(journeyId, code, activeChurch?.role);
        if (activeChurch) {
          const updated = await journeyService.getMyJourney(selectedPersonId, activeChurch.id);
          setSelectedPersonJourney(updated);
          // Refresh people list so leader screen reflects updated progress
          const refreshedPeople = await pastoralService.getPeopleUnderCare(
            activeChurch.id,
            activeChurch.role,
            activeChurch.personId || user.id
          );
          setPeople(refreshedPeople);
        }
      },
      onReviewMilestone: async (journeyId, code, reason) => {
        await journeyService.reviewMilestoneCompletion(journeyId, code, reason, activeChurch?.role);
        if (activeChurch) {
          const updated = await journeyService.getMyJourney(selectedPersonId, activeChurch.id);
          setSelectedPersonJourney(updated);
          const refreshedPeople = await pastoralService.getPeopleUnderCare(
            activeChurch.id,
            activeChurch.role,
            activeChurch.personId || user.id
          );
          setPeople(refreshedPeople);
        }
      },
      onCreateAction: (personId?: string) => {
        setActionInitialPersonId(personId || selectedPersonId);
        setSelectedPersonId(null);
        setSelectedPersonGifts(null);
        setActiveTabKey('leader_actions');
      },
      onSelectAction: () => {
        setSelectedPersonId(null);
        setSelectedPersonGifts(null);
        setActiveTabKey('leader_actions');
      },
      onBack: () => {
        setSelectedPersonId(null);
        setSelectedPersonJourney(null);
        setSelectedPersonGifts(null);
      },
      onUpdatePhoto: async (personId: string, photoUrl: string | null) => {
        if (!activeChurch) return;
        const res = await photoService.updatePersonPhoto(personId, activeChurch.id, photoUrl);
        if (!res.success) throw new Error(res.error || 'Falha ao atualizar foto');
        const refreshedPeople = await pastoralService.getPeopleUnderCare(
          activeChurch.id,
          activeChurch.role,
          activeChurch.personId || user.id
        );
        setPeople(refreshedPeople);
      },
    });
  }

  const renderActiveScreen = () => {
    if (activeTabKey === 'profile') {
      return React.createElement(MemberProfileScreen, {
        user: liveUserProfile || user,
        activeChurch,
        churches,
        currentView,
        canSwitchToLeader: canSwitch,
        onToggleRoleView: toggleView,
        onSwitchChurch: async (churchId) => {
          await switchChurch(churchId);
        },
        onUpdateProfile: async (updates) => {
          if (!user) return;
          const updated = await authService.updateUserProfile(
            user.id,
            updates,
            activeChurch?.id,
            activeChurch?.personId
          );
          setLiveUserProfile(updated);
        },
        onLogout: logout,
      });
    }

    if (currentView === 'leader') {
      switch (activeTabKey) {
        case 'leader_people':
          return React.createElement(PeopleUnderCareScreen, {
            people,
            onSelectPerson: (id) => setSelectedPersonId(id),
            onCreateActionForPerson: (personId) => {
              setActionInitialPersonId(personId);
              setActionInitialCreating(true);
              setActiveTabKey('leader_actions');
            },
          });
        case 'leader_actions':
          return React.createElement(ActionsScreen, {
            actions: pendingActions,
            people,
            initialPersonId: actionInitialPersonId,
            initialIsCreating: actionInitialCreating,
            journey:
              actionInitialPersonId && selectedPersonJourney?.personId === actionInitialPersonId
                ? selectedPersonJourney
                : null,
            onCompleteAction: async (id, notes) => {
              await pastoralService.completeAction(id, notes);
              if (activeChurch) {
                const refreshed = await pastoralService.getPendingActions(
                  activeChurch.id,
                  activeChurch.role,
                  activeChurch.personId || user.id
                );
                setPendingActions(refreshed);
              }
            },
            onCreateAction: async (act) => {
              await pastoralService.createNextStep(act);
              setActionInitialPersonId(null);
              setActionInitialCreating(false);
              setSelectedPersonJourney(null);
              if (activeChurch) {
                const refreshed = await pastoralService.getPendingActions(
                  activeChurch.id,
                  activeChurch.role,
                  activeChurch.personId || user.id
                );
                setPendingActions(refreshed);
              }
            },
            onBack: () => {
              setActionInitialPersonId(null);
              setActionInitialCreating(false);
              setSelectedPersonJourney(null);
              setActiveTabKey('leader_home');
            },
          });
        case 'leader_visitors':
          return React.createElement(VisitorsScreen, {
            visitors,
            onRegisterContact: async (visitorId, params) => {
              if (!activeChurch) return;
              await pastoralService.registerWelcomeContactAttempt(
                activeChurch.id,
                visitorId,
                activeChurch.role,
                params
              );
              const refreshedVisitors = await pastoralService.getVisitors(activeChurch.id, activeChurch.role);
              setVisitors(refreshedVisitors);
              const refreshedActions = await pastoralService.getPendingActions(
                activeChurch.id,
                activeChurch.role,
                activeChurch.personId || user.id
              );
              setPendingActions(refreshedActions);
            },
            onConvertVisitor: async (id) => {
              if (activeChurch) {
                await pastoralService.convertVisitorToMember(id, activeChurch.id, activeChurch.role);
                const refreshed = await pastoralService.getVisitors(activeChurch.id, activeChurch.role);
                setVisitors(refreshed);
              }
            },
          });
        case 'leader_home':
        default:
          return React.createElement(LeaderHomeScreen, {
            user,
            activeChurch,
            churches,
            onSwitchChurch: async (churchId) => {
              await switchChurch(churchId);
            },
            people,
            pendingActions,
            visitors,
            onToggleRoleView: toggleView,
            onNavigateToPeople: () => setActiveTabKey('leader_people'),
            onNavigateToActions: () => {
              setActionInitialCreating(false);
              setActiveTabKey('leader_actions');
            },
            onNavigateToCreateAction: () => {
              setActionInitialPersonId(null);
              setActionInitialCreating(true);
              setActiveTabKey('leader_actions');
            },
            onNavigateToVisitors: () => setActiveTabKey('leader_visitors'),
            onSelectAction: () => {
              setActionInitialCreating(false);
              setActiveTabKey('leader_actions');
            },
          });
      }
    }

    const handleCompleteMemberNextStep = async (actionId: string) => {
      if (!activeChurch) return;
      await pastoralService.completeAction(actionId, 'Concluído pelo membro via App', activeChurch.id);
      if (activeChurch.personId) {
        const refreshedSteps = await pastoralService.getMyNextSteps(
          activeChurch.personId,
          activeChurch.id,
          activeChurch.role
        );
        setMyNextSteps(refreshedSteps);
      }
      if (canSwitch) {
        const refreshedPending = await pastoralService.getPendingActions(
          activeChurch.id,
          activeChurch.role,
          activeChurch.personId || user.id
        );
        setPendingActions(refreshedPending);
      }
    };

    // Member View
    switch (activeTabKey) {
      case 'member_journey':
        return React.createElement(JourneyScreen, {
          journey,
          timeline,
          churchMilestones,
          myNextSteps,
          onCompleteNextStep: handleCompleteMemberNextStep,
          hasGiftsResult: Boolean(giftsResult),
          onNavigateToGifts: () => setActiveTabKey('member_gifts'),
          onRefresh: async () => {
            if (activeChurch && activeChurch.personId) {
              const j = await journeyService.getMyJourney(activeChurch.personId, activeChurch.id);
              setJourney(j);
              const ns = await pastoralService.getMyNextSteps(
                activeChurch.personId,
                activeChurch.id,
                activeChurch.role
              );
              setMyNextSteps(ns);
            }
          },
        });
      case 'member_gifts':
        if (giftsResult) {
          return React.createElement(GiftsResultScreen, {
            result: giftsResult,
            onRetake: () => setGiftsResult(null),
            onGoHome: () => {
              setActiveTabKey('member_home');
            },
            onRetrySync: async () => {
              if (!activeChurch) return;
              let currentPersonId = activeChurch.personId;
              if (!currentPersonId) {
                try {
                  const linkRes = await authService.linkChurchPerson(activeChurch.id);
                  if (linkRes?.personId) {
                    currentPersonId = linkRes.personId;
                    activeChurch.personId = linkRes.personId;
                  }
                } catch {
                  // Link best-effort: prossegue com a tentativa de sincronização
                }
              }
              const syncRes = await giftsService.syncPendingResult(
                currentPersonId || user.id,
                activeChurch.id,
                {
                  userProfileId: user.id,
                  isPersonLinked: Boolean(currentPersonId),
                  personName: user.fullName,
                  personEmail: user.email,
                  personPhone: user.phone || undefined,
                }
              );
              if (syncRes && giftsResult) {
                setGiftsResult({
                  ...giftsResult,
                  personId: currentPersonId || giftsResult.personId,
                  syncStatus: syncRes.status,
                  lastSyncError: syncRes.status === 'sync_failed' ? syncRes.message : undefined,
                });
              }
            },
          });
        }
        return React.createElement(GiftsTestScreen, {
          questions: giftsService.getQuestions(),
          onComplete: async (answers) => {
            if (!activeChurch) return;
            const res = giftsService.calculate(answers, activeChurch.personId || user.id, activeChurch.id);
            const syncRes = await giftsService.saveResult(res, {
              userProfileId: user.id,
              isPersonLinked: Boolean(activeChurch.personId),
              personName: user.fullName,
              personEmail: user.email,
              personPhone: user.phone || undefined,
            });
            setGiftsResult({
              ...res,
              syncStatus: syncRes.status,
              lastSyncError: syncRes.status === 'sync_failed' ? syncRes.message : undefined,
            });
            // Conclusão automática e exclusiva do marco spiritual_gifts_test (Regra P0)
            if (syncRes.status === 'synced') {
              try {
                await journeyService.syncSpiritualGiftsMilestone(
                  activeChurch.personId || user.id,
                  activeChurch.id
                );
                if (activeChurch.personId) {
                  const refreshedJourney = await journeyService.getMyJourney(
                    activeChurch.personId,
                    activeChurch.id
                  );
                  setJourney(refreshedJourney);
                }
              } catch {
                // Sincronização automática do marco é resiliente e não quebra visualização
              }
            }
          },
          onSaveDraft: async (answers) => {
            await giftsService.saveDraft(answers);
          },
        });
      case 'member_community': {
        const effectivePersonId = activeChurch?.personId || user.id;
        const canRecordMeeting = Boolean(
          myLife &&
            activeChurch &&
            (['owner', 'administrator', 'pastor'].includes(activeChurch.role) ||
              ((activeChurch.role === 'leader' || activeChurch.role === 'cell_leader') &&
                myLife.leaderId === activeChurch.personId))
        );
        const evaluatedMyMinistries = myMinistries.map((m) => ({
          ...m,
          eligibility: evaluateMinistryCriteria(m.journeyCriteria, journey, Boolean(giftsResult)),
        }));
        const evaluatedChurchMinistries = churchMinistries.map((cm) => ({
          ...cm,
          eligibility: evaluateMinistryCriteria(cm.journeyCriteria, journey, Boolean(giftsResult)),
        }));
        return React.createElement(CommunityScreen, {
          myLife,
          lifeMeetings,
          lifeMembers,
          lifeWorshipSongs,
          currentPersonId: activeChurch?.personId || null,
          canRecordLifeMeeting: canRecordMeeting,
          myMinistries: evaluatedMyMinistries,
          churchMinistries: evaluatedChurchMinistries,
          myScales,
          events,
          courses,
          churches,
          activeChurchId: activeChurch?.id,
          onSwitchChurch: async (churchId) => {
            await switchChurch(churchId);
          },
          hasGiftsTest: Boolean(giftsResult),
          onNavigateToGifts: () => setActiveTabKey('member_gifts'),
          onRecordLifeMeeting: async (params) => {
            await communityService.recordLifeMeetingWithAttendance(params);
            if (activeChurch && myLife?.id) {
              const refreshedMeetings = await communityService.getLifeMeetings(myLife.id, activeChurch.id);
              setLifeMeetings(refreshedMeetings);
            }
          },
          onMarkSelfLifeAttendance: async (meetingId, present) => {
            if (!activeChurch) return;
            await communityService.markSelfLifeAttendance(
              meetingId,
              activeChurch.id,
              effectivePersonId,
              present
            );
            if (myLife?.id) {
              const refreshedMeetings = await communityService.getLifeMeetings(myLife.id, activeChurch.id);
              setLifeMeetings(refreshedMeetings);
            }
          },
          onValidateLifeAttendances: async (meetingId, personIds) => {
            if (!activeChurch) return;
            await communityService.validateLifeAttendances(meetingId, activeChurch.id, personIds, 'validated');
            if (myLife?.id) {
              const refreshedMeetings = await communityService.getLifeMeetings(myLife.id, activeChurch.id);
              setLifeMeetings(refreshedMeetings);
            }
          },
          onPickWorshipAttachment: async () => communityService.pickWorshipAttachment(),
          onSuggestWorshipSong: async (params) => {
            if (!activeChurch) return;
            await communityService.suggestLifeWorshipSong({
              churchId: activeChurch.id,
              suggestedByPersonId: activeChurch.personId || null,
              ...params,
            });
            if (myLife?.id) {
              const refreshedSongs = await communityService.getLifeWorshipSongs(myLife.id, activeChurch.id);
              setLifeWorshipSongs(refreshedSongs);
            }
          },
          onConfirmScale: async (assignmentId) => {
            await communityService.respondToScale(assignmentId, 'confirmed', undefined, {
              churchId: activeChurch?.id,
              personId: effectivePersonId,
            });
            if (activeChurch) {
              const refreshed = await communityService.getMyScales(effectivePersonId, activeChurch.id);
              setMyScales(refreshed);
            }
          },
          onDeclineScale: async (assignmentId) => {
            await communityService.respondToScale(assignmentId, 'declined', undefined, {
              churchId: activeChurch?.id,
              personId: effectivePersonId,
            });
            if (activeChurch) {
              const refreshed = await communityService.getMyScales(effectivePersonId, activeChurch.id);
              setMyScales(refreshed);
            }
          },
          onSubstituteScale: async (assignmentId) => {
            await communityService.respondToScale(assignmentId, 'substituted', undefined, {
              churchId: activeChurch?.id,
              personId: effectivePersonId,
            });
            if (activeChurch) {
              const refreshed = await communityService.getMyScales(effectivePersonId, activeChurch.id);
              setMyScales(refreshed);
            }
          },
          onRegisterEvent: async (eventId) => {
            await communityService.registerForEvent(eventId, effectivePersonId, user.fullName);
            if (activeChurch) {
              const refreshed = await communityService.getEvents(activeChurch.id, effectivePersonId);
              setEvents(refreshed);
            }
          },
          onEnrollCourse: async (courseId) => {
            await communityService.enrollCourse(courseId, effectivePersonId);
            if (activeChurch) {
              const refreshed = await communityService.getCourses(activeChurch.id, effectivePersonId);
              setCourses(refreshed);
            }
          },
          onCompleteCourseModule: async (courseId, moduleId, totalModules, completedIds) => {
            await communityService.completeCourseModule(
              courseId,
              effectivePersonId,
              moduleId,
              totalModules,
              completedIds
            );
            if (activeChurch) {
              const refreshed = await communityService.getCourses(activeChurch.id, effectivePersonId);
              setCourses(refreshed);
            }
          },
        });
      }
      case 'member_home':
      default:
        return React.createElement(MemberHomeScreen, {
          user,
          activeChurch,
          churches,
          onSwitchChurch: async (churchId) => {
            await switchChurch(churchId);
          },
          journey,
          churchMilestones,
          nextStep: myNextSteps[0] || (!activeChurch?.personId ? pendingActions[0] : null) || null,
          onCompleteNextStep: handleCompleteMemberNextStep,
          canSwitchToLeader: canSwitch,
          onToggleRoleView: toggleView,
          onNavigateToJourney: () => setActiveTabKey('member_journey'),
          onNavigateToGifts: () => setActiveTabKey('member_gifts'),
          onNavigateToCommunity: () => setActiveTabKey('member_community'),
          onNavigateToProfile: () => setActiveTabKey('profile'),
        });
    }
  };

  return React.createElement(
    View,
    {
      testID: 'root_navigator',
      style: styles.container,
    },
    React.createElement(View, { style: styles.screenArea }, renderActiveScreen()),
    React.createElement(TabBar, {
      currentView,
      activeTabKey,
      pendingActionsBadge: pendingActions.length,
      onSelectTab: (key) => setActiveTabKey(key),
      testID: 'main_tab_bar',
    })
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundLight,
  },
  screenArea: {
    flex: 1,
  },
});
