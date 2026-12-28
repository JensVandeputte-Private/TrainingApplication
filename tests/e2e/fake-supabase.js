// Een nagebootste Supabase voor de tests: geen internet en geen echt account nodig.
// Niemand is ingelogd; de bibliotheek bevat een paar oefeningen.
window.supabase = {
  createClient() {
    const lib = [
      { id: 'Dumbbell_Bench_Press', name: 'Dumbbell Bench Press', force: 'push', level: 'beginner', mechanic: 'compound', equipment: 'dumbbell', category: 'strength', primary_muscles: ['chest'], secondary_muscles: ['triceps'], instructions: ['Lie down.', 'Press.'], images: [], owner: null },
      { id: 'Leverage_Chest_Press', name: 'Leverage Chest Press', force: 'push', level: 'beginner', mechanic: 'compound', equipment: 'machine', category: 'strength', primary_muscles: ['chest'], secondary_muscles: [], instructions: [], images: [], owner: null },
    ];
    const table = name => {
      const rows = name === 'exercises' ? lib : [];
      const q = { select: () => q, order: () => q, range: (a, b) => Promise.resolve({ data: rows.slice(a, b + 1), error: null }) };
      return q;
    };
    return {
      auth: {
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signOut: async () => {},
      },
      from: table,
    };
  },
};
