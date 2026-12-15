/** Locale dictionaries for the output-language gate surfaces. */

/** Locale namespace of the composer chip copy. */
export const LANGUAGE_GATE_NS = 'language.gate'

/** Locale namespace of the General-settings language-gate section copy. */
export const LANGUAGE_GATE_SETTINGS_NS = 'settings.languageGate'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  nav: '语言检查',
  description: '为聊天、文档和命令检查 agent 的输出语言',
  loading: '加载中',
  unavailable: '不可用',
  enabled: '启用语言检查',
  language: '默认回复语言',
  inherit: '跟随部署默认',
  off: '关闭',
  'register.colloquial': '口语',
  'register.formal': '书面语',
  'register.any': '不限',
  saveFailed: '无法保存语言检查设置',
  'chip.trigger': '语言检查，当前：{name}',
  'chip.error': '无法切换语言检查',
  'defaults.title': '默认',
  'defaults.description': '会话未单独选择时生效的部署默认值',
  'scope.title': '检查范围',
  'scope.description': '只检查符合这些模型或工作目录的会话；留空表示全部',
  'scope.entryLanguage': '语言对',
  'scope.inheritLanguage': '继承部署默认',
  'scope.modelsLoading': '正在加载模型',
  'scope.modelsEmpty': '没有可用的模型',
  'scope.legacyPatterns': '已按模型设定检查范围时，提供商/模型 pattern 不生效',
  'scope.legacyActive':
    '目前检查范围由旧 pattern 决定（{patterns}）。勾选任何模型就会改用逐模型条目。',
  'scope.workspaces': '工作目录',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description': '以逗号或空格分隔的 glob；留空表示全部',
  'checks.title': '启用的检查',
  'checks.empty': '没有可用的检查',
} satisfies Record<string, string>

/** Settings-section key union. */
export type LanguageGateSettingsKey = keyof typeof zh

/** Chip dictionary key union. */
export type LanguageGateKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  nav: 'Language check',
  description:
    'Check the agent output language for chat, documents, and commands',
  loading: 'Loading',
  unavailable: 'Unavailable',
  enabled: 'Language check enabled',
  language: 'Default reply language',
  inherit: 'Deployment default',
  off: 'Off',
  'register.colloquial': 'Colloquial',
  'register.formal': 'Formal',
  'register.any': 'Any register',
  saveFailed: 'Could not save the language check setting',
  'chip.trigger': 'Language check, current: {name}',
  'chip.error': 'Could not change the language check',
  'defaults.title': 'Default',
  'defaults.description':
    'Deployment defaults applied when a session records no selection',
  'scope.title': 'Check scope',
  'scope.description':
    'Check only sessions matching these models or working directories; empty means all',
  'scope.entryLanguage': 'Language pair',
  'scope.inheritLanguage': 'Inherit deployment default',
  'scope.modelsLoading': 'Loading models',
  'scope.modelsEmpty': 'No models available',
  'scope.legacyPatterns':
    'Provider and model patterns do not apply while per-model entries exist',
  'scope.legacyActive':
    'The current check scope is set by the legacy patterns ({patterns}). Checking a model switches the scope to per-model entries.',
  'scope.workspaces': 'Workspaces',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description': 'Comma- or space-separated globs; empty means all',
  'checks.title': 'Checks',
  'checks.empty': 'No checks available',
} satisfies Record<LanguageGateSettingsKey, string>

/** Japanese dictionary, checked against the English keys. */
export const ja = {
  nav: '言語チェック',
  description:
    'チャット、ドキュメント、コマンドのエージェント出力言語をチェックします',
  loading: '読み込み中',
  unavailable: '利用不可',
  enabled: '言語チェックを有効にする',
  language: 'デフォルトの返信言語',
  inherit: 'デプロイのデフォルト',
  off: 'オフ',
  'register.colloquial': '口語',
  'register.formal': '文語',
  'register.any': '指定なし',
  saveFailed: '言語チェックの設定を保存できませんでした',
  'chip.trigger': '言語チェック、現在: {name}',
  'chip.error': '言語チェックを切り替えられませんでした',
  'defaults.title': 'デフォルト',
  'defaults.description':
    'セッションで個別選択がない場合に適用されるデプロイのデフォルト',
  'scope.title': 'チェック範囲',
  'scope.description':
    'これらのモデルまたは作業ディレクトリに一致するセッションのみをチェックします。空の場合はすべて',
  'scope.entryLanguage': '言語ペア',
  'scope.inheritLanguage': 'デプロイのデフォルトを継承',
  'scope.modelsLoading': 'モデルを読み込み中',
  'scope.modelsEmpty': '利用可能なモデルはありません',
  'scope.legacyPatterns':
    'モデルごとのエントリがある場合、プロバイダー/モデルのパターンは適用されません',
  'scope.legacyActive':
    '現在のチェック範囲は旧パターン（{patterns}）で決まっています。モデルを1つ選択すると、モデルごとのエントリに切り替わります。',
  'scope.workspaces': 'ワークスペース',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description':
    'カンマまたはスペース区切りの glob；空の場合はすべて',
  'checks.title': '有効なチェック',
  'checks.empty': '利用可能なチェックはありません',
} satisfies Record<LanguageGateSettingsKey, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  nav: 'Comprobación de idioma',
  description:
    'Comprueba el idioma de salida del agente para chats, documentos y comandos',
  loading: 'Cargando',
  unavailable: 'No disponible',
  enabled: 'Comprobación de idioma activada',
  language: 'Idioma de respuesta predeterminado',
  inherit: 'Valor predeterminado del despliegue',
  off: 'Desactivada',
  'register.colloquial': 'Coloquial',
  'register.formal': 'Formal',
  'register.any': 'Cualquier registro',
  saveFailed:
    'No se pudo guardar la configuración de la comprobación de idioma',
  'chip.trigger': 'Comprobación de idioma, actual: {name}',
  'chip.error': 'No se pudo cambiar la comprobación de idioma',
  'defaults.title': 'Predeterminado',
  'defaults.description':
    'Valores predeterminados del despliegue aplicados cuando una sesión no registra una selección',
  'scope.title': 'Ámbito de comprobación',
  'scope.description':
    'Comprueba solo las sesiones que coincidan con estos modelos o directorios de trabajo; vacío significa todas',
  'scope.entryLanguage': 'Par de idioma',
  'scope.inheritLanguage': 'Heredar el valor predeterminado del despliegue',
  'scope.modelsLoading': 'Cargando modelos',
  'scope.modelsEmpty': 'No hay modelos disponibles',
  'scope.legacyPatterns':
    'Los patrones de proveedor y modelo no se aplican mientras existan entradas por modelo',
  'scope.legacyActive':
    'El ámbito de comprobación actual lo definen los patrones heredados ({patterns}). Marcar un modelo lo cambia a entradas por modelo.',
  'scope.workspaces': 'Espacios de trabajo',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description':
    'Glob separados por comas o espacios; vacío significa todas',
  'checks.title': 'Comprobaciones activadas',
  'checks.empty': 'No hay comprobaciones disponibles',
} satisfies Record<LanguageGateSettingsKey, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  nav: 'Contrôle de langue',
  description:
    "Contrôle la langue de sortie de l'agent pour le chat, les documents et les commandes",
  loading: 'Chargement',
  unavailable: 'Indisponible',
  enabled: 'Contrôle de langue activé',
  language: 'Langue de réponse par défaut',
  inherit: 'Valeur par défaut du déploiement',
  off: 'Désactivé',
  'register.colloquial': 'Familier',
  'register.formal': 'Soutenu',
  'register.any': 'Tout registre',
  saveFailed: "Impossible d'enregistrer le réglage du contrôle de langue",
  'chip.trigger': 'Contrôle de langue, actuel : {name}',
  'chip.error': 'Impossible de changer le contrôle de langue',
  'defaults.title': 'Par défaut',
  'defaults.description':
    "Valeurs par défaut du déploiement appliquées lorsqu'une session n'enregistre aucune sélection",
  'scope.title': 'Portée de vérification',
  'scope.description':
    'Ne vérifie que les sessions correspondant à ces modèles ou répertoires de travail ; vide signifie toutes',
  'scope.entryLanguage': 'Paire de langue',
  'scope.inheritLanguage': 'Hériter de la valeur par défaut du déploiement',
  'scope.modelsLoading': 'Chargement des modèles',
  'scope.modelsEmpty': 'Aucun modèle disponible',
  'scope.legacyPatterns':
    "Les modèles de fournisseur et de modèle ne s'appliquent pas tant que des entrées par modèle existent",
  'scope.legacyActive':
    'La portée de vérification actuelle est définie par les motifs hérités ({patterns}). Cocher un modèle le passe aux entrées par modèle.',
  'scope.workspaces': 'Espaces de travail',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description':
    'Glob séparés par des virgules ou des espaces ; vide signifie toutes',
  'checks.title': 'Vérifications activées',
  'checks.empty': 'Aucune vérification disponible',
} satisfies Record<LanguageGateSettingsKey, string>

/** German dictionary, checked against the English keys. */
export const de = {
  nav: 'Sprachprüfung',
  description:
    'Prüft die Ausgabesprache des Agenten für Chat, Dokumente und Befehle',
  loading: 'Laden',
  unavailable: 'Nicht verfügbar',
  enabled: 'Sprachprüfung aktiviert',
  language: 'Standard-Antwortsprache',
  inherit: 'Bereitstellungsstandard',
  off: 'Aus',
  'register.colloquial': 'Umgangssprache',
  'register.formal': 'Schriftsprache',
  'register.any': 'Beliebiges Register',
  saveFailed:
    'Die Einstellung der Sprachprüfung konnte nicht gespeichert werden',
  'chip.trigger': 'Sprachprüfung, aktuell: {name}',
  'chip.error': 'Die Sprachprüfung konnte nicht gewechselt werden',
  'defaults.title': 'Standard',
  'defaults.description':
    'Bereitstellungsstandards, angewendet wenn eine Session keine Auswahl erfasst',
  'scope.title': 'Prüfbereich',
  'scope.description':
    'Nur Sessions prüfen, die diesen Modellen oder Arbeitsverzeichnissen entsprechen; leer bedeutet alle',
  'scope.entryLanguage': 'Sprachpaar',
  'scope.inheritLanguage': 'Bereitstellungsstandard erben',
  'scope.modelsLoading': 'Modelle werden geladen',
  'scope.modelsEmpty': 'Keine Modelle verfügbar',
  'scope.legacyPatterns':
    'Anbieter- und Modellmuster gelten nicht, solange Einträge pro Modell existieren',
  'scope.legacyActive':
    'Der aktuelle Prüfbereich wird durch die Alt-Muster ({patterns}) festgelegt. Das Anlicken eines Modells wechselt ihn zu Einträgen pro Modell.',
  'scope.workspaces': 'Arbeitsbereiche',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description':
    'Kommata- oder leerzeichengetrennte Globuster; leer bedeutet alle',
  'checks.title': 'Aktivierte Prüfungen',
  'checks.empty': 'Keine Prüfungen verfügbar',
} satisfies Record<LanguageGateSettingsKey, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  nav: 'Проверка языка',
  description: 'Проверяет язык вывода агента для чата, документов и команд',
  loading: 'Загрузка',
  unavailable: 'Недоступно',
  enabled: 'Проверка языка включена',
  language: 'Язык ответа по умолчанию',
  inherit: 'Значение развёртывания по умолчанию',
  off: 'Выключено',
  'register.colloquial': 'Разговорный',
  'register.formal': 'Письменный',
  'register.any': 'Любой регистр',
  saveFailed: 'Не удалось сохранить настройку проверки языка',
  'chip.trigger': 'Проверка языка, текущий: {name}',
  'chip.error': 'Не удалось переключить проверку языка',
  'defaults.title': 'По умолчанию',
  'defaults.description':
    'Значения развёртывания по умолчанию, применяемые, когда сессия не выбирает язык',
  'scope.title': 'Область проверки',
  'scope.description':
    'Проверять только сессии, соответствующие этим моделям или рабочим каталогам; пусто означает все',
  'scope.entryLanguage': 'Языковая пара',
  'scope.inheritLanguage': 'Наследовать значение развёртывания по умолчанию',
  'scope.modelsLoading': 'Загрузка моделей',
  'scope.modelsEmpty': 'Нет доступных моделей',
  'scope.legacyPatterns':
    'Шаблоны провайдера и модели не применяются, пока существуют записи по моделям',
  'scope.legacyActive':
    'Текущая область проверки задаётся устаревшими шаблонами ({patterns}). Отметка модели переключает её на записи по моделям.',
  'scope.workspaces': 'Рабочие области',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description':
    'Glob, разделённые запятыми или пробелами; пусто означает все',
  'checks.title': 'Включённые проверки',
  'checks.empty': 'Нет доступных проверок',
} satisfies Record<LanguageGateSettingsKey, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  nav: 'Verificação de idioma',
  description:
    'Verifica o idioma de saída do agente para chats, documentos e comandos',
  loading: 'Carregando',
  unavailable: 'Indisponível',
  enabled: 'Verificação de idioma ativada',
  language: 'Idioma de resposta padrão',
  inherit: 'Padrão da implantação',
  off: 'Desativada',
  'register.colloquial': 'Coloquial',
  'register.formal': 'Formal',
  'register.any': 'Qualquier registro',
  saveFailed: 'Não foi possível salvar a configuração de verificação de idioma',
  'chip.trigger': 'Verificação de idioma, atual: {name}',
  'chip.error': 'Não foi possível alterar a verificação de idioma',
  'defaults.title': 'Padrão',
  'defaults.description':
    'Padrões da implantação aplicados quando a sessão não registra uma seleção',
  'scope.title': 'Escopo de verificação',
  'scope.description':
    'Verifica apenas as sessões que correspondam a esses modelos ou diretórios de trabalho; vazio significa todos',
  'scope.entryLanguage': 'Par de idioma',
  'scope.inheritLanguage': 'Herdar o padrão da implantação',
  'scope.modelsLoading': 'Carregando modelos',
  'scope.modelsEmpty': 'Nenhum modelo disponível',
  'scope.legacyPatterns':
    'Padrões de provedor e modelo não se aplicam enquanto existirem entradas por modelo',
  'scope.legacyActive':
    'O escopo de verificação atual é definido pelos padrões herdados ({patterns}). Marcar um modelo o muda para entradas por modelo.',
  'scope.workspaces': 'Espaços de trabalho',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'workspaces.description':
    'Globs separados por vírgulas ou espaços; vazio significa todos',
  'checks.title': 'Verificações ativadas',
  'checks.empty': 'Nenhuma verificação disponível',
} satisfies Record<LanguageGateSettingsKey, string>

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Composer chip copy. */
    'language.gate': LanguageGateSettingsKey
    /** General-settings language-gate section copy. */
    'settings.languageGate': LanguageGateSettingsKey
  }
}
