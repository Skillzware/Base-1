// The chosen sidekick: the LED matrix dither blob, without the drips, with the agent layer on top.
Roamie.register(Roamie.ditherKit({
  id: 'sidekick', label: 'Sidekick', matrix: true, pixel: 1.3, glow: 0.55, speed: 80,
  pal: [[4, 10, 24], [17, 48, 112], [45, 118, 242], [118, 170, 255], [216, 236, 255]],
  plugin: (kit) => Roamie.agentPlugin?.(kit) ?? null,
}));
