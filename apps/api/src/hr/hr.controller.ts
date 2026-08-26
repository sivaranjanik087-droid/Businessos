import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { Roles } from '../auth/decorators/roles.decorator';
import type { OrgRole } from '@prisma/client';
import {
  CreateApplicationDto,
  CreateCandidateDto,
  CreateDepartmentDto,
  CreateEmployeeDto,
  CreateJobOpeningDto,
  UpdateApplicationStageDto,
  UpdateEmployeeDto,
  UpdateJobOpeningDto,
} from './dto/hr.dto';
import { HrService } from './hr.service';

const HR: Array<OrgRole> = ['OWNER', 'ADMIN', 'HR_MANAGER'];

@Controller('hr')
export class HrController {
  constructor(private readonly hr: HrService) {}

  // --- Departments -----------------------------------------------------------

  @Get('departments')
  listDepartments() {
    return this.hr.listDepartments();
  }

  @Roles(...HR)
  @HttpCode(201)
  @Post('departments')
  createDepartment(@Body() dto: CreateDepartmentDto) {
    return this.hr.createDepartment(dto);
  }

  @Roles(...HR)
  @Delete('departments/:id')
  deleteDepartment(@Param('id') id: string) {
    return this.hr.deleteDepartment(id);
  }

  // --- Employees ---------------------------------------------------------------

  @Get('employees')
  listEmployees(@Query() query: Record<string, unknown>) {
    return this.hr.listEmployees(query);
  }

  @Roles(...HR)
  @HttpCode(201)
  @Post('employees')
  createEmployee(@Body() dto: CreateEmployeeDto) {
    return this.hr.createEmployee(dto);
  }

  @Roles(...HR)
  @Patch('employees/:id')
  updateEmployee(@Param('id') id: string, @Body() dto: UpdateEmployeeDto) {
    return this.hr.updateEmployee(id, dto);
  }

  @Roles(...HR)
  @Get('headcount')
  headcount() {
    return this.hr.headcount();
  }

  // --- Hiring pipeline ------------------------------------------------------------

  @Get('job-openings')
  listJobOpenings(@Query() query: Record<string, unknown>) {
    return this.hr.listJobOpenings(query);
  }

  @Roles(...HR)
  @HttpCode(201)
  @Post('job-openings')
  createJobOpening(@Body() dto: CreateJobOpeningDto) {
    return this.hr.createJobOpening(dto);
  }

  @Roles(...HR)
  @Patch('job-openings/:id')
  updateJobOpening(@Param('id') id: string, @Body() dto: UpdateJobOpeningDto) {
    return this.hr.updateJobOpening(id, dto);
  }

  @Get('candidates')
  listCandidates(@Query() query: Record<string, unknown>) {
    return this.hr.listCandidates(query);
  }

  @Roles(...HR)
  @HttpCode(201)
  @Post('candidates')
  createCandidate(@Body() dto: CreateCandidateDto) {
    return this.hr.createCandidate(dto);
  }

  @Roles(...HR)
  @HttpCode(201)
  @Post('applications')
  apply(@Body() dto: CreateApplicationDto) {
    // Creation lives here (thin): delegate to service for validation.
    return this.hr.apply(dto.candidateId, dto.jobOpeningId);
  }

  @Roles(...HR)
  @Patch('applications/:id/stage')
  updateApplicationStage(
    @Param('id') id: string,
    @Body() dto: UpdateApplicationStageDto,
  ) {
    return this.hr.updateApplicationStage(id, dto.stage, dto.rating, dto.notes);
  }
}
