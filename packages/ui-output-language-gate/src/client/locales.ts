/** Locale dictionaries for the output-language gate surfaces. */

/** Locale namespace of the composer chip copy. */
export const LANGUAGE_GATE_NS = 'language.gate'

/** Locale namespace of the General-settings defaults row copy. */
export const LANGUAGE_GATE_SETTINGS_NS = 'settings.languageGate'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'title': '语言检查',
  'description': '为聊天、文档和命令检查 agent 的输出语言',
  'loading': '加载中',
  'unavailable': '不可用',
  'enabled': '启用语言检查',
  'language': '默认回复语言',
  'inherit': '跟随部署默认',
  'off': '关闭',
  'register.colloquial': '口语',
  'register.formal': '书面语',
  'register.any': '不限',
  'saveFailed': '无法保存语言检查设置',
  'chip.trigger': '语言检查，当前：{name}',
  'chip.error': '无法切换语言检查',
  'scope.title': '检查范围',
  'scope.description': '只检查符合这些路由或工作目录的会话；留空表示全部',
  'scope.providers': '提供商',
  'scope.models': '模型',
  'scope.workspaces': '工作目录',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': '启用的检查',
  'checks.empty': '没有可用的检查',
} satisfies Record<string, string>

/** Settings-row key union. */
export type LanguageGateSettingsKey = keyof typeof zh

/** Chip dictionary key union. */
export type LanguageGateKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'title': 'Language check',
  'description': 'Check the agent output language for chat, documents, and commands',
  'loading': 'Loading',
  'unavailable': 'Unavailable',
  'enabled': 'Language check enabled',
  'language': 'Default reply language',
  'inherit': 'Deployment default',
  'off': 'Off',
  'register.colloquial': 'Colloquial',
  'register.formal': 'Formal',
  'register.any': 'Any register',
  'saveFailed': 'Could not save the language check setting',
  'chip.trigger': 'Language check, current: {name}',
  'chip.error': 'Could not change the language check',
  'scope.title': 'Check scope',
  'scope.description': 'Check only sessions matching these routes or working directories; empty means all',
  'scope.providers': 'Providers',
  'scope.models': 'Models',
  'scope.workspaces': 'Workspaces',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': 'Checks',
  'checks.empty': 'No checks available',
} satisfies Record<LanguageGateSettingsKey, string>

/** Japanese dictionary, checked against the English keys. */
export const ja = {
  'title': '言語チェック',
  'description': 'チャット、ドキュメント、コマンドのエージェント出力言語をチェックします',
  'loading': '読み込み中',
  'unavailable': '利用不可',
  'enabled': '言語チェックを有効にする',
  'language': 'デフォルトの返信言語',
  'inherit': 'デプロイのデフォルト',
  'off': 'オフ',
  'register.colloquial': '口語',
  'register.formal': '文語',
  'register.any': '指定なし',
  'saveFailed': '言語チェックの設定を保存できませんでした',
  'chip.trigger': '言語チェック、現在: {name}',
  'chip.error': '言語チェックを切り替えられませんでした',
  'scope.title': 'チェック範囲',
  'scope.description': 'これらのルートまたは作業ディレクトリに一致するセッションのみをチェックします。空の場合はすべて',
  'scope.providers': 'プロバイダー',
  'scope.models': 'モデル',
  'scope.workspaces': 'ワークスペース',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': '有効なチェック',
  'checks.empty': '利用可能なチェックはありません',
} satisfies Record<LanguageGateSettingsKey, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'title': 'Comprobación de idioma',
  'description': 'Comprueba el idioma de salida del agente para chats, documentos y comandos',
  'loading': 'Cargando',
  'unavailable': 'No disponible',
  'enabled': 'Comprobación de idioma activada',
  'language': 'Idioma de respuesta predeterminado',
  'inherit': 'Valor predeterminado del despliegue',
  'off': 'Desactivada',
  'register.colloquial': 'Coloquial',
  'register.formal': 'Formal',
  'register.any': 'Cualquier registro',
  'saveFailed': 'No se pudo guardar la configuración de la comprobación de idioma',
  'chip.trigger': 'Comprobación de idioma, actual: {name}',
  'chip.error': 'No se pudo cambiar la comprobación de idioma',
  'scope.title': 'Ámbito de comprobación',
  'scope.description': 'Comprueba solo las sesiones que coincidan con estas rutas o directorios de trabajo; vacío significa todas',
  'scope.providers': 'Proveedores',
  'scope.models': 'Modelos',
  'scope.workspaces': 'Espacios de trabajo',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': 'Comprobaciones activadas',
  'checks.empty': 'No hay comprobaciones disponibles',
} satisfies Record<LanguageGateSettingsKey, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'title': 'Contrôle de langue',
  'description': "Contrôle la langue de sortie de l'agent pour le chat, les documents et les commandes",
  'loading': 'Chargement',
  'unavailable': 'Indisponible',
  'enabled': 'Contrôle de langue activé',
  'language': 'Langue de réponse par défaut',
  'inherit': 'Valeur par défaut du déploiement',
  'off': 'Désactivé',
  'register.colloquial': 'Familier',
  'register.formal': 'Soutenu',
  'register.any': 'Tout registre',
  'saveFailed': "Impossible d'enregistrer le réglage du contrôle de langue",
  'chip.trigger': 'Contrôle de langue, actuel : {name}',
  'chip.error': 'Impossible de changer le contrôle de langue',
  'scope.title': 'Portée de vérification',
  'scope.description': 'Ne vérifie que les sessions correspondant à ces routes ou répertoires de travail ; vide signifie toutes',
  'scope.providers': 'Fournisseurs',
  'scope.models': 'Modèles',
  'scope.workspaces': 'Espaces de travail',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': 'Vérifications activées',
  'checks.empty': 'Aucune vérification disponible',
} satisfies Record<LanguageGateSettingsKey, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'title': 'Sprachprüfung',
  'description': 'Prüft die Ausgabesprache des Agenten für Chat, Dokumente und Befehle',
  'loading': 'Laden',
  'unavailable': 'Nicht verfügbar',
  'enabled': 'Sprachprüfung aktiviert',
  'language': 'Standard-Antwortsprache',
  'inherit': 'Bereitstellungsstandard',
  'off': 'Aus',
  'register.colloquial': 'Umgangssprache',
  'register.formal': 'Schriftsprache',
  'register.any': 'Beliebiges Register',
  'saveFailed': 'Die Einstellung der Sprachprüfung konnte nicht gespeichert werden',
  'chip.trigger': 'Sprachprüfung, aktuell: {name}',
  'chip.error': 'Die Sprachprüfung konnte nicht gewechselt werden',
  'scope.title': 'Prüfbereich',
  'scope.description': 'Nur Sessions prüfen, die diesen Routen oder Arbeitsverzeichnissen entsprechen; leer bedeutet alle',
  'scope.providers': 'Anbieter',
  'scope.models': 'Modelle',
  'scope.workspaces': 'Arbeitsbereiche',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': 'Aktivierte Prüfungen',
  'checks.empty': 'Keine Prüfungen verfügbar',
} satisfies Record<LanguageGateSettingsKey, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'title': 'Проверка языка',
  'description': 'Проверяет язык вывода агента для чата, документов и команд',
  'loading': 'Загрузка',
  'unavailable': 'Недоступно',
  'enabled': 'Проверка языка включена',
  'language': 'Язык ответа по умолчанию',
  'inherit': 'Значение развёртывания по умолчанию',
  'off': 'Выключено',
  'register.colloquial': 'Разговорный',
  'register.formal': 'Письменный',
  'register.any': 'Любой регистр',
  'saveFailed': 'Не удалось сохранить настройку проверки языка',
  'chip.trigger': 'Проверка языка, текущий: {name}',
  'chip.error': 'Не удалось переключить проверку языка',
  'scope.title': 'Область проверки',
  'scope.description': 'Проверять только сессии, соответствующие этим маршрутам или рабочим каталогам; пусто означает все',
  'scope.providers': 'Провайдеры',
  'scope.models': 'Модели',
  'scope.workspaces': 'Рабочие области',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': 'Включённые проверки',
  'checks.empty': 'Нет доступных проверок',
} satisfies Record<LanguageGateSettingsKey, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'title': 'Verificação de idioma',
  'description': 'Verifica o idioma de saída do agente para chat, documentos e comandos',
  'loading': 'Carregando',
  'unavailable': 'Indisponível',
  'enabled': 'Verificação de idioma ativada',
  'language': 'Idioma de resposta padrão',
  'inherit': 'Padrão da implantação',
  'off': 'Desativada',
  'register.colloquial': 'Coloquial',
  'register.formal': 'Formal',
  'register.any': 'Qualquer registro',
  'saveFailed': 'Não foi possível salvar a configuração da verificação de idioma',
  'chip.trigger': 'Verificação de idioma, atual: {name}',
  'chip.error': 'Não foi possível alterar a verificação de idioma',
  'scope.title': 'Escopo de verificação',
  'scope.description': 'Verifica apenas as sessões que correspondam a essas rotas ou diretórios de trabalho; vazio significa todas',
  'scope.providers': 'Provedores',
  'scope.models': 'Modelos',
  'scope.workspaces': 'Espaços de trabalho',
  'scope.providersPlaceholder': 'deepseek*, openai*',
  'scope.modelsPlaceholder': 'Qwen4*, qwen*',
  'scope.workspacesPlaceholder': '~/work/*, /repo/*',
  'checks.title': 'Verificações ativadas',
  'checks.empty': 'Nenhuma verificação disponível',
} satisfies Record<LanguageGateSettingsKey, string>
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Composer chip copy. */
    'language.gate': LanguageGateSettingsKey
    /** General-settings defaults row copy. */
    'settings.languageGate': LanguageGateSettingsKey
  }
}
