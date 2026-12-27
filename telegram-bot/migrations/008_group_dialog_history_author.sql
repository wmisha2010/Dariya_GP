-- Добавляет идентификацию автора в GroupDialogHistory для статистики активности.
-- Не запускать без проверки совместимости в Production.
ALTER TABLE GroupDialogHistory ADD COLUMN userId TEXT;
ALTER TABLE GroupDialogHistory ADD COLUMN isBot INTEGER;
