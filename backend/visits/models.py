
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from branches.models import Branch
from vehicles.models import CreditAccount, Vehicle
from services.models import Service
from staff.models import StaffProfile

class Visit(models.Model):
    class Status(models.TextChoices):
        CHECKED_IN = 'CHECKED_IN', 'Checked In'
        IN_PROGRESS = 'IN_PROGRESS', 'In Progress'
        COMPLETED = 'COMPLETED', 'Completed'
        CANCELLED = 'CANCELLED', 'Cancelled'

    class PaymentMode(models.TextChoices):
        IMMEDIATE = 'IMMEDIATE', 'Immediate Payment'
        CREDIT = 'CREDIT', 'Credit Account'

    vehicle = models.ForeignKey(
        Vehicle,
        on_delete=models.PROTECT,
        related_name='visits',
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        related_name='visits',
    )
    checked_in_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='vehicle_checkins',
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.CHECKED_IN,
    )

    payment_mode = models.CharField(
        max_length=20,
        choices=PaymentMode.choices,
        default=PaymentMode.IMMEDIATE,
    )

    credit_account = models.ForeignKey(CreditAccount, on_delete=models.PROTECT, related_name="visits", null=True, blank=True)

    # Automatic service completion controls.
    auto_completion_enabled = models.BooleanField(default=True)
    auto_completion_started_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    arrival_time = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    plastic_mat_count = models.PositiveIntegerField(default=0)
    woolen_mat_count = models.PositiveIntegerField(default=0)
    comment = models.TextField(blank=True)

    bargaining_discount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
    )
    discount_reason = models.CharField(
        max_length=255,
        blank=True,
        default='',
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-arrival_time']

    def __str__(self):
        return f"{self.vehicle.registration_number} - Visit #{self.id}"

class VisitService(models.Model):
    visit = models.ForeignKey(
        Visit,
        on_delete=models.PROTECT,
        related_name='visit_services',
    )
    service = models.ForeignKey(
        Service,
        on_delete=models.PROTECT,
        related_name='visit_records',
    )
    service_name = models.CharField(max_length=150)
    service_code = models.CharField(max_length=30)
    service_category = models.CharField(max_length=20)
    pricing_mode = models.CharField(
        max_length=20,
        choices=Service.PricingMode.choices,
        default=Service.PricingMode.FIXED,
    )
    vehicle_category_name = models.CharField(
        max_length=80,
        blank=True,
        default='',
    )
    original_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
    )

    loyalty_discount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
    )

    zero_price_reason = models.CharField(
        max_length=255,
        blank=True,
        default='',
    )
    duration_minutes = models.PositiveIntegerField(
        null=True,
        blank=True,
    )
    requires_timer = models.BooleanField(default=True)
    added_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='added_visit_services',
    )
    added_at = models.DateTimeField(auto_now_add=True)

    is_removed = models.BooleanField(default=False)
    removed_at = models.DateTimeField(null=True, blank=True)
    removed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='removed_visit_services',
        null=True,
        blank=True,
    )
    removal_reason = models.TextField(blank=True)

    class Meta:
        ordering = ['added_at']

    def __str__(self):
        return f"{self.service_name} - Visit #{self.visit_id}"

class ServiceAssignment(models.Model):
    class Shift(models.TextChoices):
        DAY = 'DAY', 'Day'
        NIGHT = 'NIGHT', 'Night'

    visit_service = models.ForeignKey(
        VisitService,
        on_delete=models.PROTECT,
        related_name='assignments',
    )
    staff = models.ForeignKey(
        StaffProfile,
        on_delete=models.PROTECT,
        related_name='service_assignments',
    )
    shift = models.CharField(
        max_length=10,
        choices=Shift.choices,
        null=True,
        blank=True,
        default=None,
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='made_service_assignments',
    )
    assigned_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='completed_service_assignments',
        null=True,
        blank=True,
    )
    is_active = models.BooleanField(default=True)
    removed_at = models.DateTimeField(null=True, blank=True)
    removed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='removed_service_assignments',
        null=True,
        blank=True,
    )
    removal_reason = models.TextField(blank=True)

    class Meta:
        ordering = ['assigned_at']
        constraints = [
            models.UniqueConstraint(
                fields=['visit_service', 'staff'],
                condition=models.Q(is_active=True),
                name='unique_active_staff_service_assignment',
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(
                        completed_at__isnull=True,
                        completed_by__isnull=True,
                    )
                    | models.Q(
                        completed_at__isnull=False,
                        completed_by__isnull=False,
                    )
                ),
                name='service_assignment_completion_consistency',
            ),
        ]

    @property
    def is_completed(self):
        return self.completed_at is not None

    def __str__(self):
        return (
            f"{self.staff.staff_number} assigned to "
            f"{self.visit_service.service_name}"
        )

class VisitAutoCompletionAudit(models.Model):
    visit = models.ForeignKey(
        Visit,
        on_delete=models.PROTECT,
        related_name='auto_completion_audit_logs',
    )
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='visit_auto_completion_changes',
    )
    old_enabled = models.BooleanField()
    new_enabled = models.BooleanField()
    changed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-changed_at']
        verbose_name = 'Visit Auto Completion Change'
        verbose_name_plural = 'Visit Auto Completion Changes'

    def __str__(self):
        return (
            f'Visit #{self.visit_id} automatic completion '
            f'changed to {self.new_enabled} at {self.changed_at}'
        )

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError(
                'Automatic completion audit records cannot be modified.'
            )
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError(
            'Automatic completion audit records cannot be deleted.'
        )

from .assignment_corrections import ServiceAssignmentCorrection